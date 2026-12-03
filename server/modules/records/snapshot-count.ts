// 只复用同一 PostgreSQL 可见快照下的精确计数，不复用记录或权限判定。
import { createHash } from "node:crypto";
import { snapshotOf, type Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";

const MAX_ENTRIES = 128;
const MAX_AGE_MS = 4000;
type Query = { sql: string; parameters: readonly unknown[] };

export class SnapshotCount {
  private readonly counts = new Map<string, { total: number; expires: number }>();
  private readonly pending = new Map<string, Promise<number>>();

  async read(trx: Trx, auth: Auth, query: Query, compute: () => Promise<number>): Promise<number> {
    // 必须在只读 REPEATABLE READ 事务内，与权限加载、计数及取页共用可见快照。
    if (!auth.tenantId) return compute();
    const observation = snapshotOf(trx);
    if (!observation?.snapshot) return compute();
    const key = createHash("sha256")
      .update(JSON.stringify([auth.tenantId, auth.userId, auth.roleId, observation.instance, observation.snapshot, query.sql, query.parameters]))
      .digest("base64url");
    const now = performance.now();
    const hit = this.counts.get(key);
    if (hit && hit.expires > now) return hit.total;
    const active = this.pending.get(key);
    if (active) return active;
    if (this.pending.size >= MAX_ENTRIES) return compute();
    const task = compute();
    this.pending.set(key, task);
    try {
      const total = await task;
      if (this.counts.size >= MAX_ENTRIES) this.counts.delete(this.counts.keys().next().value!);
      this.counts.set(key, { total, expires: now + MAX_AGE_MS });
      return total;
    } finally {
      this.pending.delete(key);
    }
  }
}
