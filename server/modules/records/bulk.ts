// 批量修改 / 删除（以及单条删除）：整批用集合式查询——一次加锁读、一次校验、一次写、一次写审计，
// SQL 往返次数和条数无关（§2.3）；整批一个事务，任一条不合法全部不改。
// 删除照各对象规则（L-12 / C-15 / K-05 / O-14 / AP-12，DQ-02）：限制照旧，连带的任务一起进回收站，被解除的关联逐条写进审计（同一个服务端 batchId）以便日后恢复。
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import { hasCapability, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { auditMany, diff, type AuditEntry } from "../audit/audit.ts";
import { captureOptionHistory, optionHistoryKey, pickOptionHistory } from "./option-history.ts";
import { opFilter, viewFilter } from "./scope.ts";
import { applyCompanyRelationships, lockContactChanges } from "./company-relationships.ts";
import { assertVisibleRefs, holdTaskParents } from "./project.ts";
import { loose, refColumns, toApi, type RawRow } from "./repo.ts";
import { resolveOptions, toColumns } from "./service.ts";
import { applyStatusRules } from "./rules.ts";

type TenantAuth = Auth & { tenantId: string };

/** 一次查出并锁住整批（按看的人的范围）；少一条就当不存在。 */
async function lockAll(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[], op: "edit" | "delete"): Promise<RawRow[]> {
  const allowed = opFilter(auth, object, op, "empty");
  const rows = (await loose(trx)
    .selectFrom(objects[object].table)
    .selectAll()
    .select((eb) => sql<boolean>`${allowed(eb as never)}`.as("rule_allows_write"))
    .where("id", "in", ids)
    .where("deleted_at", "is", null)
    .where(viewFilter(auth, object) as never)
    .orderBy("id")
    .forUpdate()
    .execute()) as (RawRow & { rule_allows_write: boolean | null })[];
  if (rows.length !== ids.length) throw new AppError("NOT_FOUND");
  if (rows.some((r) => r.rule_allows_write !== true)) throw new AppError("FORBIDDEN");
  return rows.map(({ rule_allows_write: _allowed, ...row }) => row as RawRow);
}

const blocked = (reason: string) => new AppError("RECORD_DELETE_BLOCKED", { reason });

// 连带明细全在数据库里一条语句做完：改数据 + 每条受影响记录写一条带 batchId 的审计（DQ-02 同批恢复按 batchId 找回），
// 应用只拿回条数——连带的任务 / 线索 / 联系人关系再多，内存和往返都不随之增长（§2.3）。
// 恢复批次（DQ-02）：每次删除在事务里由服务端生成一个 batchId，主记录和连带审计都存它；同批恢复只认 batchId。
// request_id 只用于日志排查（它可由调用方传入，不保证每次业务操作唯一）。
type Ctx = { auth: TenantAuth; object: ObjectKey; requestId: string; batchId: string };
const auditRow = (c: Ctx, action: string, object: string) => sql`${c.auth.tenantId}::uuid, ${c.auth.userId}::uuid, ${action}, ${object}`;

/** 任务挂在被删记录上：只挂这一条的一起进回收站；还挂着别的（线索 / 公司 / 商机）的保留并解除这条关联。 */
async function cascadeTasks(trx: Trx, c: Ctx, col: "lead_id" | "company_id" | "opportunity_id", ids: string[]) {
  const [o1, o2] = (["lead_id", "company_id", "opportunity_id"] as const).filter((x) => x !== col);
  const r = await sql<{ deleted: string; detached: string }>`
    WITH del AS (
      UPDATE app.tasks SET deleted_at = now(), deleted_by = ${c.auth.userId}
      WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) AND deleted_at IS NULL AND ${sql.ref(o1!)} IS NULL AND ${sql.ref(o2!)} IS NULL
      RETURNING id, ${sql.ref(col)} AS parent),
    det AS (
      UPDATE app.tasks t SET ${sql.ref(col)} = NULL
      FROM (SELECT id, ${sql.ref(col)} AS old FROM app.tasks
            WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) AND deleted_at IS NULL AND (${sql.ref(o1!)} IS NOT NULL OR ${sql.ref(o2!)} IS NOT NULL) FOR UPDATE) o
      WHERE t.id = o.id RETURNING t.id, o.old),
    a AS (
      INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
      SELECT ${auditRow(c, "task.cascadeDelete", "tasks")}, id, jsonb_build_object('batchId', ${c.batchId}::text, 'via', ${c.object}::text, 'from', parent), ${c.requestId} FROM del
      UNION ALL
      SELECT ${auditRow(c, "task.detached", "tasks")}, id, jsonb_build_object('batchId', ${c.batchId}::text, 'via', ${c.object}::text, 'column', ${col}::text, 'from', old), ${c.requestId} FROM det)
    SELECT (SELECT count(*) FROM del) AS deleted, (SELECT count(*) FROM det) AS detached`.execute(trx);
  return { deletedTasks: Number(r.rows[0]!.deleted), detachedTasks: Number(r.rows[0]!.detached) };
}

/** 线索转化去向指着被删记录的，清掉链接（K-05 / O-14 / C-15）。 */
async function clearLeadLinks(trx: Trx, c: Ctx, col: "converted_company_id" | "converted_contact_id" | "converted_opportunity_id", ids: string[]) {
  const r = await sql<{ n: string }>`
    WITH cl AS (
      UPDATE app.leads l SET ${sql.ref(col)} = NULL
      FROM (SELECT id, ${sql.ref(col)} AS old FROM app.leads WHERE ${sql.ref(col)} = ANY(${ids}::uuid[]) FOR UPDATE) o
      WHERE l.id = o.id RETURNING l.id, o.old),
    a AS (
      INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
      SELECT ${auditRow(c, "lead.linkCleared", "leads")}, id, jsonb_build_object('batchId', ${c.batchId}::text, 'via', ${c.object}::text, 'column', ${col}::text, 'from', old), ${c.requestId} FROM cl)
    SELECT count(*) AS n FROM cl`.execute(trx);
  return { clearedLeads: Number(r.rows[0]!.n) };
}

/** K-05：删联系人时解除它和商机的关系，每条关系在商机上记一条审计。 */
async function removeContactLinks(trx: Trx, c: Ctx, ids: string[]) {
  const r = await sql<{ n: string }>`
    WITH rm AS (DELETE FROM app.opportunity_contacts WHERE contact_id = ANY(${ids}::uuid[]) RETURNING opportunity_id, contact_id, role_id),
    a AS (
      INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
      SELECT ${auditRow(c, "opportunity.contactRemoved", "opportunities")}, opportunity_id, jsonb_build_object('batchId', ${c.batchId}::text, 'contactId', contact_id, 'roleId', role_id), ${c.requestId} FROM rm)
    SELECT count(*) AS n FROM rm`.execute(trx);
  return { removedContactLinks: Number(r.rows[0]!.n) };
}

export async function deleteRecords(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[], requestId: string): Promise<number> {
  const rows = await lockAll(trx, auth, object, ids, "delete");
  const c: Ctx = { auth, object, requestId, batchId: randomUUID() };
  const effects: Record<string, number> = {};
  if (object === "leads") {
    if (rows.some((r) => r.converted_at)) throw blocked("已转化的线索不能删");
    Object.assign(effects, await cascadeTasks(trx, c, "lead_id", ids));
  } else if (object === "companies") {
    // C-15（况野 2026-12-03 确认）：公司下还有联系人或商机时不能删，先处理它们；整个租户内计数，不受查看范围影响
    const used = await sql<{ n: number }>`
      SELECT (SELECT count(*) FROM app.contacts WHERE company_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL)
           + (SELECT count(*) FROM app.opportunities WHERE company_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL) AS n`.execute(trx);
    if (Number(used.rows[0]!.n) > 0) throw blocked("公司下还有联系人或商机，请先删除或移走");
    Object.assign(effects, await cascadeTasks(trx, c, "company_id", ids), await clearLeadLinks(trx, c, "converted_company_id", ids));
  } else if (object === "contacts") {
    Object.assign(effects, await removeContactLinks(trx, c, ids), await clearLeadLinks(trx, c, "converted_contact_id", ids));
  } else if (object === "opportunities") {
    const appr = await sql<{ n: number }>`SELECT count(*) AS n FROM app.approvals WHERE opportunity_id = ANY(${ids}::uuid[]) AND deleted_at IS NULL`.execute(
      trx,
    );
    if (Number(appr.rows[0]!.n) > 0) throw blocked("有审批的商机不能删，可以改成输单");
    Object.assign(effects, await cascadeTasks(trx, c, "opportunity_id", ids), await clearLeadLinks(trx, c, "converted_opportunity_id", ids));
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
  // 每条主记录一条删除审计，都带 batchId；连带效果只记条数（明细是上面逐条写的、带同一 batchId 的审计，同批恢复据此还原，DQ-02）
  await auditMany(
    trx,
    auth,
    ids.map((id, i): AuditEntry => ({
      action: "record.delete",
      object,
      recordId: id,
      changes: { batchId: c.batchId, batchSize: ids.length, ...(i === 0 ? effects : {}) },
    })),
    requestId,
  );
  return ids.length;
}

export async function bulkUpdate(trx: Trx, auth: TenantAuth, object: ObjectKey, ids: string[], patch: Record<string, unknown>, requestId: string) {
  if (patch.custom !== undefined) throw new AppError("VALIDATION_FAILED", {}, [{ path: "patch.custom", message: "自定义字段不能批量改" }]);
  const values = toColumns(object, patch);
  if (object === "tasks") await holdTaskParents(trx, auth, values);
  await lockContactChanges(trx, auth, object, values);
  const rows = await lockAll(trx, auth, object, ids, "edit");
  if (values.owner_id !== undefined && !hasCapability(auth.permissions, "assign") && rows.some((r) => r.owner_id !== values.owner_id))
    throw new AppError("FORBIDDEN");
  for (const f of objects[object].fields)
    if (f.required && values[f.column] === null) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "必填" }]);
  await resolveOptions(trx, object, values, {} as RawRow); // 同一组值，校验一次
  const changedRefs = Object.fromEntries(
    refColumns(object)
      .filter(
        ({ column }) => typeof values[column] === "string" && rows.some((row) => String(row[column]).toLowerCase() !== String(values[column]).toLowerCase()),
      )
      .map(({ column }) => [column, values[column]]),
  );
  await assertVisibleRefs(trx, auth, object, changedRefs, {});
  await applyCompanyRelationships(trx, auth, object, values, rows, requestId);
  await applyStatusRules(trx, auth, object, values, rows, requestId);
  if (!Object.keys(values).length) return ids.length;
  const after = (await loose(trx).updateTable(objects[object].table).set(values).where("id", "in", ids).returningAll().execute()) as RawRow[];
  const before = new Map(rows.map((r) => [r.id, r]));
  const entries: (AuditEntry & { changes: Record<string, unknown> })[] = [];
  for (const a of after) {
    const changes = diff(toApi(object, before.get(a.id)!), toApi(object, a));
    delete changes.updatedAt;
    if (Object.keys(changes).length) entries.push({ action: "record.update", object, recordId: a.id, changes });
  }
  // One lookup for the batch; each audit row stores only the labels for its own changed fields.
  const captions = await captureOptionHistory(
    trx,
    object,
    entries.map((entry) => entry.changes),
  );
  if (captions)
    for (const entry of entries) {
      const own = pickOptionHistory(object, entry.changes, captions);
      if (own) entry.changes[optionHistoryKey] = own;
    }
  await auditMany(trx, auth, entries, requestId);
  return ids.length;
}
