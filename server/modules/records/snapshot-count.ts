// 只复用同一 PostgreSQL 可见快照下的精确 SQL 聚合值，不复用记录或权限判定。
import { createHash } from "node:crypto";
import { snapshotOf, type Trx } from "../../db/tx.ts";
import { canReadAll } from "./scope.ts";
import type { Auth } from "../../http/env.ts";

const MAX_ENTRIES = 128;
const MAX_AGE_MS = 4000;
type Query = { sql: string; parameters: readonly unknown[] };

export class SnapshotAggregate<T> {
  private readonly values = new Map<string, { value: T; expires: number }>();
  private readonly pending = new Map<string, Promise<T>>();

  async read(trx: Trx, auth: Auth, query: Query, compute: () => Promise<T>): Promise<T> {
    return this.readInScope(trx, auth.tenantId, ["member", auth.userId, auth.roleId], query, compute);
  }

  protected async readInScope(trx: Trx, tenantId: string | null, scope: readonly unknown[], query: Query, compute: () => Promise<T>): Promise<T> {
    // 必须在只读 REPEATABLE READ 事务内，与权限加载、计数及取页共用可见快照。
    if (!tenantId) return compute();
    const observation = snapshotOf(trx);
    if (!observation?.snapshot) return compute();
    const key = createHash("sha256")
      .update(JSON.stringify([tenantId, scope, observation.instance, observation.snapshot, query.sql, query.parameters]))
      .digest("base64url");
    const now = performance.now();
    const hit = this.values.get(key);
    if (hit && hit.expires > now) return hit.value;
    const active = this.pending.get(key);
    if (active) return active;
    if (this.pending.size >= MAX_ENTRIES) return compute();
    const task = compute();
    this.pending.set(key, task);
    try {
      const value = await task;
      if (this.values.size >= MAX_ENTRIES) this.values.delete(this.values.keys().next().value!);
      this.values.set(key, { value, expires: now + MAX_AGE_MS });
      return value;
    } finally {
      this.pending.delete(key);
    }
  }
}

class ContactSearchIds extends SnapshotAggregate<string[]> {
  readAll(trx: Trx, auth: Auth, query: Query, compute: () => Promise<string[]>): Promise<string[]> {
    return this.readInScope(trx, auth.tenantId, ["exact-contact-keys"], query, compute);
  }
}

const canShareContactSearch = (auth: Auth) => canReadAll(auth, "contacts") && canReadAll(auth, "companies");

export class SnapshotCount extends SnapshotAggregate<number> {
  private readonly contactIds = new ContactSearchIds();

  contactSearch(trx: Trx, auth: Auth, query: Query, compute: () => Promise<number>, allowShared: boolean): Promise<number> {
    if (allowShared && canShareContactSearch(auth)) {
      return this.readInScope(trx, auth.tenantId, ["all-contact-search-with-company"], query, compute);
    }
    return this.read(trx, auth, query, compute);
  }

  contactKeys(trx: Trx, auth: Auth, query: Query, compute: () => Promise<string[]>, allowShared: boolean): Promise<string[]> {
    if (allowShared && canShareContactSearch(auth)) return this.contactIds.readAll(trx, auth, query, compute);
    return this.contactIds.read(trx, auth, query, compute);
  }
}
