// 审计 / 变更历史：只追加。业务写操作在同一事务里调用，保证「改了就有记录」。
import type { Auth } from "../../http/env.ts";
import type { Trx } from "../../db/tx.ts";

export type AuditEntry = { action: string; object: string; recordId?: string | null; changes?: Record<string, unknown> };

export async function audit(trx: Trx, auth: Auth & { tenantId: string }, e: AuditEntry, requestId?: string): Promise<void> {
  await trx
    .insertInto("app.audit_log")
    .values({
      tenant_id: auth.tenantId,
      actor_id: auth.userId,
      action: e.action,
      object: e.object,
      record_id: e.recordId ?? null,
      changes: JSON.stringify(e.changes ?? {}),
      request_id: requestId ?? null,
    })
    .execute();
}

/** 只记真正变了的字段：{ 字段: [旧值, 新值] }。 */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = [before[k] ?? null, after[k] ?? null];
  }
  return out;
}
