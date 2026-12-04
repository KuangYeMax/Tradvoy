// M1 关联业务规则。调用方已校验负责记录的写权限；隐含的关联更新留审计，不向调用方返回其他人的记录。
import { sql } from "kysely";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import type { Trx } from "../../db/tx.ts";
import { AppError } from "../../http/errors.ts";
import { getRecordForWrite, type RawRow } from "./repo.ts";
import { relatedViewFilter } from "./scope.ts";

type TenantAuth = Auth & { tenantId: string };
type Columns = Record<string, unknown>;
const companyId = (value: unknown) => (typeof value === "string" ? value.toLowerCase() : undefined);
const blocked = (message: string) => new AppError("VALIDATION_FAILED", {}, [{ path: "companyId", message }]);

/** 更换主要联系人前拿同一租户的事务锁，再锁具体记录，避免两个切换操作互相锁住对方。 */
export async function lockContactCompanyMutation(trx: Trx, auth: TenantAuth) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`contact-primary:${auth.tenantId}`}, 0))`.execute(trx);
}

export async function lockContactChanges(trx: Trx, auth: TenantAuth, object: ObjectKey, values: Columns, create = false) {
  if (object !== "contacts" || !(values.is_primary === true || (!create && values.company_id !== undefined))) return;
  await lockContactCompanyMutation(trx, auth);
}

export async function applyCompanyRelationships(trx: Trx, auth: TenantAuth, object: ObjectKey, values: Columns, rows: RawRow[], requestId: string) {
  const next = companyId(values.company_id);
  const moved = next ? rows.filter((r) => companyId(r.company_id) !== next) : [];
  if (object === "contacts") {
    // K-04：仅检查仍存在的原公司商机，不用联系人当前的可见范围“删掉”业务约束。
    if (moved.length) {
      const ids = moved.map((r) => r.id);
      const linked = await sql`
        SELECT 1 FROM app.opportunity_contacts oc
        JOIN app.contacts c ON c.tenant_id=oc.tenant_id AND c.id=oc.contact_id
        JOIN app.opportunities o ON o.tenant_id=oc.tenant_id AND o.id=oc.opportunity_id AND o.company_id=c.company_id
        WHERE oc.contact_id=ANY(${ids}::uuid[]) AND o.deleted_at IS NULL LIMIT 1`.execute(trx);
      if (linked.rows.length) throw blocked("该联系人仍关联原公司的商机，请先从商机移除后再换公司。");
    }
    if (values.is_primary === true || (next && values.is_primary !== false && moved.some((r) => r.is_primary === true))) {
      const picks = new Map<string, string | null>();
      const pick = (company: string, id: string | null) => {
        if (picks.has(company)) throw new AppError("VALIDATION_FAILED", {}, [{ path: "primary", message: "每家公司只能选一位主要联系人。" }]);
        picks.set(company, id);
      };
      if (!rows.length && next) pick(next, null);
      for (const r of rows) {
        const target = next ?? companyId(r.company_id);
        if (target && (values.is_primary === true || (r.is_primary === true && target !== companyId(r.company_id)))) pick(target, r.id);
      }
      await sql`
        WITH changed AS (
          UPDATE app.contacts c SET is_primary=false, updated_at=now()
          FROM unnest(${[...picks.keys()]}::uuid[], ${[...picks.values()]}::uuid[]) AS picked(company_id,contact_id)
          WHERE c.company_id=picked.company_id AND c.id IS DISTINCT FROM picked.contact_id
            AND c.deleted_at IS NULL AND c.is_primary
          RETURNING c.id
        )
        INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
        SELECT ${auth.tenantId}, ${auth.userId}, 'record.update','contacts',id,
               jsonb_build_object('primary',jsonb_build_array(true,false)), ${requestId}
        FROM changed`.execute(trx);
    }
  } else if (object === "opportunities" && moved.length) {
    // O-12：当前事务已独占锁定这些商机，任务写入也须先锁其父记录。
    const ids = moved.map((r) => r.id);
    const tasks = await trx.selectFrom("app.tasks").select("id").where("opportunity_id", "in", ids).where("deleted_at", "is", null).executeTakeFirst();
    if (tasks) throw blocked("该商机已有任务，不能更换所属公司。");
    const actorVisible = trx
      .selectFrom("app.contacts")
      .select("id")
      .where("deleted_at", "is", null)
      .where("id", "in", sql<string>`(SELECT contact_id FROM removed)`)
      .where(relatedViewFilter(auth, "contacts") as never);
    await sql`
      WITH removed AS (
        DELETE FROM app.opportunity_contacts oc USING app.contacts c, app.opportunities o
        WHERE oc.opportunity_id=ANY(${ids}::uuid[]) AND o.tenant_id=oc.tenant_id AND o.id=oc.opportunity_id
          AND c.tenant_id=oc.tenant_id AND c.id=oc.contact_id AND c.company_id=o.company_id
        RETURNING oc.opportunity_id, oc.contact_id, oc.role_id
      ), actor_visible AS (${actorVisible})
      INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
      SELECT ${auth.tenantId}, ${auth.userId}, 'opportunity.contactRemoved','opportunities',opportunity_id,
             jsonb_build_object('contactId',contact_id,'roleId',role_id,'showContactName',actor_visible.id IS NOT NULL), ${requestId}
      FROM removed LEFT JOIN actor_visible ON actor_visible.id=removed.contact_id`.execute(trx);
  }
}

/** O-12 确认框仅列当前操作者看得见的旧公司联系人；从不返回不可见名单或数量。 */
export async function previewOpportunityCompanyChange(trx: Trx, auth: TenantAuth, id: string) {
  const row = await getRecordForWrite(trx, auth, "opportunities", id, "edit", false);
  const task = await trx.selectFrom("app.tasks").select("id").where("opportunity_id", "=", id).where("deleted_at", "is", null).executeTakeFirst();
  if (task) throw blocked("该商机已有任务，不能更换所属公司。");
  const contacts = await trx
    .selectFrom("app.contacts")
    .select(["id", "name"])
    .where("deleted_at", "is", null)
    .where("company_id", "=", String(row.company_id))
    .where(relatedViewFilter(auth, "contacts") as never)
    .where("id", "in", trx.selectFrom("app.opportunity_contacts").select("contact_id").where("opportunity_id", "=", id))
    .orderBy("name")
    .orderBy("id")
    .limit(51)
    .execute();
  return { names: contacts.slice(0, 50).map((r) => r.name), truncated: contacts.length > 50 };
}
