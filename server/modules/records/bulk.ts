// 批量修改 / 删除（以及单条删除）：整批用集合式查询——一次加锁读、一次校验、一次写、一次写审计，
// SQL 往返次数和条数无关（§2.3）；整批一个事务，任一条不合法全部不改。
// 删除照各对象规则（L-12 / C-15 / K-05 / O-14 / AP-12，DQ-02）：限制照旧，连带的任务一起进回收站，被解除的关联写进审计以便日后恢复。
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import { hasCapability, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { auditMany, diff, type AuditEntry } from "../audit/audit.ts";
import { assertCanDelete, assertCanEdit, viewFilter } from "./scope.ts";
import { loose, toApi, type RawRow } from "./repo.ts";
import { resolveOptions, toColumns } from "./service.ts";

type TenantAuth = Auth & { tenantId: string };

/** 一次查出并锁住整批（按看的人的范围）；少一条就当不存在。 */
async function lockAll(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[]): Promise<RawRow[]> {
  const rows = (await loose(trx)
    .selectFrom(objects[object].table)
    .selectAll()
    .where("id", "in", ids)
    .where("deleted_at", "is", null)
    .where(viewFilter(auth, object) as never)
    .forUpdate()
    .execute()) as RawRow[];
  if (rows.length !== ids.length) throw new AppError("NOT_FOUND");
  return rows;
}

const blocked = (reason: string) => new AppError("RECORD_DELETE_BLOCKED", { reason });

/** 任务挂在被删记录上：只挂这一条的一起进回收站；还挂着别的（线索 / 公司 / 商机）的保留并解除这条关联。 */
async function cascadeTasks(trx: Trx, auth: TenantAuth, col: "lead_id" | "company_id" | "opportunity_id", ids: string[]) {
  const others = (["lead_id", "company_id", "opportunity_id"] as const).filter((c) => c !== col);
  const deleted = await sql<{ id: string }>`
    UPDATE app.tasks SET deleted_at = now(), deleted_by = ${auth.userId}
    WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) AND deleted_at IS NULL AND ${sql.ref(others[0])} IS NULL AND ${sql.ref(others[1])} IS NULL
    RETURNING id`.execute(trx);
  const detached = await sql<{ id: string; from: string }>`
    UPDATE app.tasks t SET ${sql.ref(col)} = NULL FROM (SELECT id, ${sql.ref(col)} AS old FROM app.tasks WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) AND deleted_at IS NULL FOR UPDATE) o
    WHERE t.id = o.id RETURNING t.id, o.old AS from`.execute(trx);
  return { deletedTasks: deleted.rows.map((r) => r.id), detachedTasks: detached.rows };
}

/** 线索转化去向指着被删记录的，清掉链接（K-05 / O-14 / C-15）。 */
async function clearLeadLinks(trx: Trx, col: "converted_company_id" | "converted_contact_id" | "converted_opportunity_id", ids: string[]) {
  const r = await sql<{ id: string; from: string }>`
    UPDATE app.leads l SET ${sql.ref(col)} = NULL FROM (SELECT id, ${sql.ref(col)} AS old FROM app.leads WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) FOR UPDATE) o
    WHERE l.id = o.id RETURNING l.id, o.old AS from`.execute(trx);
  return r.rows;
}

export async function deleteRecords(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[], requestId: string): Promise<number> {
  const rows = await lockAll(trx, auth, object, ids);
  for (const r of rows) assertCanDelete(auth, object, r);
  const extra: AuditEntry[] = [];
  const effects: Record<string, unknown> = {};
  if (object === "leads") {
    if (rows.some((r) => r.converted_at)) throw blocked("已转化的线索不能删");
    Object.assign(effects, await cascadeTasks(trx, auth, "lead_id", ids));
  } else if (object === "companies") {
    // C-15（推定，需求官再核）：公司下还有联系人或商机时不能删，先处理它们
    const used = await sql<{ n: number }>`
      SELECT (SELECT count(*) FROM app.contacts WHERE company_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL)
           + (SELECT count(*) FROM app.opportunities WHERE company_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL) AS n`.execute(trx);
    if (Number(used.rows[0]!.n) > 0) throw blocked("公司下还有联系人或商机，请先删除或移走");
    Object.assign(effects, await cascadeTasks(trx, auth, "company_id", ids), { clearedLeads: await clearLeadLinks(trx, "converted_company_id", ids) });
  } else if (object === "contacts") {
    const removed = await sql<{ opportunity_id: string; contact_id: string; role_id: string | null }>`
      DELETE FROM app.opportunity_contacts WHERE contact_id = ANY(${ids}::uuid[]) RETURNING opportunity_id, contact_id, role_id`.execute(trx);
    for (const r of removed.rows)
      extra.push({
        action: "opportunity.contactRemoved",
        object: "opportunities",
        recordId: r.opportunity_id,
        changes: { contactId: r.contact_id, roleId: r.role_id },
      });
    Object.assign(effects, { clearedLeads: await clearLeadLinks(trx, "converted_contact_id", ids) });
  } else if (object === "opportunities") {
    const appr = await sql<{ n: number }>`SELECT count(*) AS n FROM app.approvals WHERE opportunity_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL`.execute(
      trx,
    );
    if (Number(appr.rows[0]!.n) > 0) throw blocked("有审批的商机不能删，可以改成输单");
    Object.assign(effects, await cascadeTasks(trx, auth, "opportunity_id", ids), { clearedLeads: await clearLeadLinks(trx, "converted_opportunity_id", ids) });
  } else if (object === "approvals") {
    // AP-12：申请人只能删自己的草稿和已撤回的；其他状态要有审批管理权
    if (rows.some((r) => !["draft", "withdrawn"].includes(String(r.status))) && !hasCapability(auth.permissions, "approve"))
      throw blocked("只能删草稿或已撤回的申请");
  }
  await loose(trx)
    .updateTable(objects[object].table)
    .set({ deleted_at: sql`now()`, deleted_by: auth.userId })
    .where("id", "in", ids)
    .execute();
  // 连带效果记在这批第一条的审计里（同批恢复时据此还原，DQ-02）
  const batch = ids.length > 1 ? { batch: ids } : {};
  await auditMany(
    trx,
    auth,
    [...ids.map((id, i): AuditEntry => ({ action: "record.delete", object, recordId: id, changes: i === 0 ? { ...batch, ...effects } : batch })), ...extra],
    requestId,
  );
  return ids.length;
}

export async function bulkUpdate(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[], patch: Record<string, unknown>, requestId: string) {
  if (patch.custom !== undefined) throw new AppError("VALIDATION_FAILED", {}, [{ path: "patch.custom", message: "自定义字段不能批量改" }]);
  const rows = await lockAll(trx, auth, object, ids);
  for (const r of rows) assertCanEdit(auth, object, r);
  const values = toColumns(object, patch);
  if (values.owner_id !== undefined && !hasCapability(auth.permissions, "assign") && rows.some((r) => r.owner_id !== values.owner_id))
    throw new AppError("FORBIDDEN");
  for (const f of objects[object].fields)
    if (f.required && values[f.column] === null) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "必填" }]);
  await resolveOptions(trx, object, values, {} as RawRow); // 同一组值，校验一次
  if (!Object.keys(values).length) return ids.length;
  const after = (await loose(trx).updateTable(objects[object].table).set(values).where("id", "in", ids).returningAll().execute()) as RawRow[];
  const before = new Map(rows.map((r) => [r.id, r]));
  const entries: AuditEntry[] = [];
  for (const a of after) {
    const changes = diff(toApi(object, before.get(a.id)!), toApi(object, a));
    delete changes.updatedAt;
    if (Object.keys(changes).length) entries.push({ action: "record.update", object, recordId: a.id, changes });
  }
  await auditMany(trx, auth, entries, requestId);
  return ids.length;
}
