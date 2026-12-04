import { sql } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { audit } from "../audit/audit.ts";

type TenantAuth = Auth & { tenantId: string };

/** 业务动作已通过权限、已锁住这条线索。自动推进只认租户的内置键，不覆盖已处理状态。 */
export async function markLeadWorked(trx: Trx, auth: TenantAuth, lead: { id: string; statusId: unknown }, requestId: string | undefined) {
  if (typeof lead.statusId !== "string") return;
  const status = (key: string) =>
    trx.selectFrom("app.options").select("id").where("tenant_id", "=", auth.tenantId).where("set_key", "=", "leadStatus").where("key", "=", key);
  const working = status("working").where("kind", "=", "open").where("archived_at", "is", null);
  const next = await trx
    .updateTable("app.leads")
    .set({ status_id: working, updated_at: sql`now()` })
    .where("tenant_id", "=", auth.tenantId)
    .where("id", "=", lead.id)
    .where("deleted_at", "is", null)
    .where("converted_at", "is", null)
    .where("status_id", "=", status("new"))
    .where((eb) => eb.exists(working))
    .returning("status_id")
    .executeTakeFirst();
  if (next)
    await audit(trx, auth, { action: "record.update", object: "leads", recordId: lead.id, changes: { statusId: [lead.statusId, next.status_id] } }, requestId);
}
