import { sql } from "kysely";
import {
  companyConversionFields,
  contactConversionFields,
  conversionValuePresent,
  leadConversionProposal,
  opportunityConversionFields,
} from "../../../shared/lead-conversion.ts";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { z } from "../../http/openapi.ts";
import { audit, diff } from "../audit/audit.ts";
import { lockContactCompanyMutation } from "./company-relationships.ts";
import { projectRecord } from "./project.ts";
import { getRecord, getRecordForWrite, toApi } from "./repo.ts";
import { schemas } from "./schemas.ts";
import { viewFilter } from "./scope.ts";
import { createRecord, updateRecord } from "./service.ts";

type TenantAuth = Auth & { tenantId: string };
type Values = Record<string, unknown>;
type Entity = "companies" | "contacts";
const pick = (who: Entity | "opportunities", keys: readonly string[]) =>
  z.object(Object.fromEntries(keys.map((key) => [key, schemas[who].update.shape[key]!]))).strict();

export const LeadConversionInput = z
  .object({
    companyId: z.uuid().optional(),
    company: pick("companies", companyConversionFields).optional(),
    overwriteCompanyFields: z.array(z.enum(companyConversionFields)).max(companyConversionFields.length).optional(),
    contactId: z.uuid().optional(),
    contact: pick("contacts", contactConversionFields).optional(),
    overwriteContactFields: z.array(z.enum(contactConversionFields)).max(contactConversionFields.length).optional(),
    createOpportunity: z.boolean().default(false),
    opportunity: pick("opportunities", opportunityConversionFields).optional(),
  })
  .strict();

type Conversion = z.infer<typeof LeadConversionInput>;

function valid(who: Entity | "opportunities", mode: "create" | "update", input: Values) {
  const result = schemas[who][mode].safeParse(input);
  if (!result.success) {
    throw new AppError(
      "VALIDATION_FAILED",
      {},
      result.error.issues.map((i) => ({ path: [who, ...i.path].join("."), message: "请检查此字段的格式或必填项。" })),
    );
  }
  return result.data;
}

async function systemOption(trx: Trx, set: string, key: string, builtin = false) {
  const option = await trx
    .selectFrom("app.options")
    .select("id")
    .where("set_key", "=", set)
    .where("key", "=", key)
    .where("archived_at", "is", null)
    .$if(builtin, (q) => q.where("builtin", "=", true))
    .forShare()
    .executeTakeFirst();
  if (!option) throw new AppError("VALIDATION_FAILED", {}, [{ path: set, message: "转化需要的状态选项不可用。" }]);
  return option.id;
}

async function writeLink(
  trx: Trx,
  auth: TenantAuth,
  entity: Entity,
  desired: Values,
  selected: Values | undefined,
  overwrite: readonly string[],
  forcedOnCreate: Values,
  requestId: string,
) {
  if (!selected) {
    const data = Object.fromEntries(Object.entries(desired).filter(([, v]) => conversionValuePresent(v)));
    return createRecord(trx, auth, entity, valid(entity, "create", { ...data, ...forcedOnCreate }), requestId);
  }
  const changes = Object.fromEntries(
    Object.entries(desired).filter(
      ([key, value]) => conversionValuePresent(value) && (!conversionValuePresent(selected[key]) || overwrite.includes(key)) && selected[key] !== value,
    ),
  );
  if (!Object.keys(changes).length) return selected;
  return updateRecord(trx, auth, entity, String(selected.id), valid(entity, "update", changes), requestId);
}

async function rebindTasks(trx: Trx, auth: TenantAuth, leadId: string, companyId: string, opportunityId: string | null, requestId: string) {
  // 原版允许这次已授权的业务动作改挂同公司的历史任务，保留原线索、任务所有人和参与人。
  // 条数不影响往返次数，且不会把任务字段或隐藏记帐号带回转化响应。
  await sql`
    WITH old AS (
      SELECT id, company_id, opportunity_id FROM app.tasks
      WHERE tenant_id = ${auth.tenantId} AND lead_id = ${leadId} AND deleted_at IS NULL
      ORDER BY id FOR UPDATE
    ), moved AS (
      UPDATE app.tasks t SET company_id = ${companyId}, opportunity_id = ${opportunityId}, updated_at = now()
      FROM old WHERE t.tenant_id = ${auth.tenantId} AND t.id = old.id
        AND (old.company_id IS DISTINCT FROM ${companyId}::uuid OR old.opportunity_id IS DISTINCT FROM ${opportunityId}::uuid)
      RETURNING t.id, old.company_id, old.opportunity_id
    )
    INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
    SELECT ${auth.tenantId}, ${auth.userId}, 'record.update', 'tasks', id,
      jsonb_build_object('companyId', jsonb_build_array(company_id, ${companyId}::uuid),
        'opportunityId', jsonb_build_array(opportunity_id, ${opportunityId}::uuid)), ${requestId} FROM moved
  `.execute(trx);
}

export async function convertLead(trx: Trx, auth: TenantAuth, id: string, input: Conversion, requestId: string) {
  const check = await getRecordForWrite(trx, auth, "leads", id, "edit", false);
  if (check.converted_at) throw new AppError("RECORD_READONLY", { reason: "已转化的线索只读" });
  // 对已选公司保持与任务父项相同的公司→线索加锁方向；获取联系人之前协调主要联系人和换公司操作。
  if (input.contactId) await lockContactCompanyMutation(trx, auth);
  const pickedCompany = input.companyId
    ? toApi("companies", await getRecord(trx, "companies", input.companyId, viewFilter(auth, "companies") as never, true))
    : undefined;
  // 等锁后重查当前人的行级写入权限与只读状态。同行并发只会成功一次。
  const original = await getRecordForWrite(trx, auth, "leads", id, "edit");
  if (original.converted_at) throw new AppError("RECORD_READONLY", { reason: "已转化的线索只读" });
  const lead = toApi("leads", original);
  const proposed = leadConversionProposal(lead);
  const company = await writeLink(
    trx,
    auth,
    "companies",
    { ...proposed.company, ...input.company },
    pickedCompany,
    input.overwriteCompanyFields ?? [],
    pickedCompany ? {} : { statusId: await systemOption(trx, "companyStatus", "qualified") },
    requestId,
  );
  const companyId = String(company.id);
  const pickedContact = input.contactId
    ? toApi("contacts", await getRecord(trx, "contacts", input.contactId, viewFilter(auth, "contacts") as never, true))
    : undefined;
  if (pickedContact && pickedContact.companyId !== companyId) throw new AppError("REFERENCE_INVALID", { field: "contactId", fieldZh: "联系人" });
  const contact = await writeLink(
    trx,
    auth,
    "contacts",
    { ...proposed.contact, ...input.contact },
    pickedContact,
    input.overwriteContactFields ?? [],
    { companyId, employed: true },
    requestId,
  );
  const contactId = String(contact.id);
  let opportunityId: string | null = null;
  if (input.createOpportunity) {
    const opportunity = await createRecord(
      trx,
      auth,
      "opportunities",
      valid("opportunities", "create", {
        name: company.name,
        ...input.opportunity,
        companyId,
        ownerId: lead.ownerId,
        source: lead.source,
        stageId: await systemOption(trx, "stage", "qualification"),
      }),
      requestId,
    );
    opportunityId = String(opportunity.id);
    await trx
      .insertInto("app.opportunity_contacts")
      .values({
        tenant_id: auth.tenantId,
        opportunity_id: opportunityId,
        contact_id: contactId,
        role_id: await systemOption(trx, "contactRole", "other"),
      })
      .execute();
    await audit(trx, auth, { action: "opportunity.contactAdded", object: "opportunities", recordId: opportunityId, changes: { contactId } }, requestId);
  }
  const status = await systemOption(trx, "leadStatus", "converted", true);
  const after = await trx
    .updateTable("app.leads")
    .set({
      status_id: status,
      invalid_reason_id: null,
      converted_at: sql`now()`,
      converted_company_id: companyId,
      converted_contact_id: contactId,
      converted_opportunity_id: opportunityId,
      updated_at: sql`now()`,
    })
    .where("id", "=", id)
    .where("converted_at", "is", null)
    .returningAll()
    .executeTakeFirstOrThrow();
  await rebindTasks(trx, auth, id, companyId, opportunityId, requestId);
  const converted = toApi("leads", after as typeof original);
  const changes = diff(lead, converted);
  delete changes.updatedAt;
  await audit(trx, auth, { action: "lead.convert", object: "leads", recordId: id, changes }, requestId);
  // WhatsApp 的对话尚未进入当前仓库；将来接入时，在此事务内改挂，绝不发送任何消息。
  const projected = await projectRecord(trx, auth, "leads", converted);
  return {
    id,
    statusId: status,
    convertedAt: String(converted.convertedAt),
    companyId: typeof projected.convertedCompanyId === "string" ? projected.convertedCompanyId : null,
    contactId: typeof projected.convertedContactId === "string" ? projected.convertedContactId : null,
    opportunityId: typeof projected.convertedOpportunityId === "string" ? projected.convertedOpportunityId : null,
  };
}
