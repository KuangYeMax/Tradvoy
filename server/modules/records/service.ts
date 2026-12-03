// 记录的新建 / 修改 / 删除：权限、默认值、选项归属、自定义字段、变更留痕都在一个事务里完成。
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import { normalizePhone } from "../../../shared/phone.ts";
import { hasCapability, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { addressUpdate } from "./address.ts";
import type { Trx } from "../../db/tx.ts";
import { audit, diff } from "../audit/audit.ts";
import { mergeCustom, type FieldDefRow } from "../custom-fields/values.ts";
import { assertCanCreate } from "./scope.ts";
import { getRecordForWrite, loose, toApi, type RawRow } from "./repo.ts";
import { assertVisibleRefs, holdTaskParents } from "./project.ts";
import { applyCompanyRelationships, lockContactChanges } from "./company-relationships.ts";
import { applyCreateDefaults, applyStatusRules } from "./rules.ts";

type TenantAuth = Auth & { tenantId: string };
type Input = Record<string, unknown> & { custom?: Record<string, unknown> };

export async function fieldDefs(trx: Trx, object: ObjectKey): Promise<FieldDefRow[]> {
  return (await trx
    .selectFrom("app.custom_field_defs")
    .select(["key", "name", "type", "required", "config", "disabled_at", "default_value", "unique_value"])
    .where("object", "=", object)
    .orderBy("sort")
    .execute()) as FieldDefRow[];
}

/** 选项字段：必须属于对应选项集；新值不能选已归档的选项；没填时用该集排第一的选项。 */
export async function resolveOptions(trx: Trx, object: ObjectKey, values: Record<string, unknown>, before: RawRow | null): Promise<void> {
  const optionFields = objects[object].fields.filter((f) => f.type === "option");
  const ids = optionFields.map((f) => values[f.column]).filter((v): v is string => typeof v === "string");
  const found = ids.length ? await trx.selectFrom("app.options").select(["id", "set_key", "archived_at"]).where("id", "in", ids).execute() : [];
  for (const f of optionFields) {
    const v = values[f.column];
    if (v === undefined && !before && f.required) {
      const first = await trx
        .selectFrom("app.options")
        .select("id")
        .where("set_key", "=", f.optionSet!)
        .where("archived_at", "is", null)
        .orderBy("sort")
        .executeTakeFirst();
      values[f.column] = first?.id;
      continue;
    }
    if (typeof v !== "string" || before?.[f.column] === v) continue;
    const o = found.find((x) => x.id === v);
    if (!o || o.set_key !== f.optionSet) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "不是这个字段的选项" }]);
    if (o.archived_at) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "这个选项已归档，不能再选" }]);
  }
}

export function toColumns(object: ObjectKey, input: Input): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of objects[object].fields) {
    const value = input[f.key];
    if (value !== undefined) out[f.column] = f.key === "phone" && typeof value === "string" ? normalizePhone(value) || null : value;
  }
  return out;
}

/** 设了「唯一」的自定义字段（DQ-07 底层）：同一公司同一对象里未删除的记录不能重复。按字段加事务级咨询锁，并发也不会漏。 */
async function assertUnique(
  trx: Trx,
  auth: TenantAuth,
  object: ObjectKey,
  defs: FieldDefRow[],
  custom: Record<string, unknown>,
  selfId: string | null,
): Promise<void> {
  // 只按稳定字段键取锁，不依赖管理员可修改的显示顺序。
  const uniqueDefs = defs.filter((d) => d.unique_value && custom[d.key] !== undefined).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const d of uniqueDefs) {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`uniq:${auth.tenantId}:${object}:${d.key}`}))`.execute(trx);
    const value = custom[d.key];
    const stored = sql`(custom -> ${d.key}::text)`;
    const incoming = sql`${JSON.stringify(value)}::jsonb`;
    let q = loose(trx)
      .selectFrom(objects[object].table)
      .select("id")
      .where("tenant_id", "=", auth.tenantId)
      .where("deleted_at", "is", null)
      // 正向包含供 GIN 筛候选；多选再做反向包含，按集合判重且不改存储顺序。
      .where(sql<boolean>`custom @> ${JSON.stringify({ [d.key]: value })}::jsonb`)
      .where(d.type === "multiSelect" ? sql<boolean>`jsonb_typeof(${stored}) = 'array' AND ${incoming} @> ${stored}` : sql<boolean>`${stored} = ${incoming}`)
      .limit(1);
    if (selfId) q = q.where("id", "<>", selfId);
    if (await q.executeTakeFirst()) throw new AppError("CONFLICT", { field: d.name });
  }
}

export async function createRecord(trx: Trx, auth: TenantAuth, object: ObjectKey, input: Input, requestId: string) {
  assertCanCreate(auth, object);
  const values = toColumns(object, input);
  await lockContactChanges(trx, auth, object, values, true);
  values.owner_id ??= auth.userId;
  if (values.owner_id !== auth.userId && !hasCapability(auth.permissions, "assign")) throw new AppError("FORBIDDEN");
  if (object === "opportunities" && !values.currency) {
    values.currency = (await trx.selectFrom("app.tenants").select("currency").executeTakeFirstOrThrow()).currency; // S-01 默认币种
  }
  await applyCreateDefaults(trx, object, values);
  await resolveOptions(trx, object, values, null);
  await assertVisibleRefs(trx, auth, object, values);
  await applyCompanyRelationships(trx, auth, object, values, [], requestId);
  await applyStatusRules(trx, auth, object, values, null, requestId);
  const defs = await fieldDefs(trx, object);
  const custom = mergeCustom(defs, {}, input.custom, true);
  await assertUnique(trx, auth, object, defs, custom, null);
  const row = (await loose(trx)
    .insertInto(objects[object].table)
    .values({ ...values, tenant_id: auth.tenantId, created_by: auth.userId, custom: JSON.stringify(custom) })
    .returningAll()
    .executeTakeFirstOrThrow()) as RawRow;
  await audit(
    trx,
    auth,
    { action: "record.create", object, recordId: row.id, changes: { ...input, ...(input.phone !== undefined && { phone: row.phone }) } },
    requestId,
  );
  return toApi(object, row);
}

export async function updateRecord(trx: Trx, auth: TenantAuth, object: ObjectKey, id: string, input: Input, requestId: string) {
  const values = toColumns(object, input);
  if (object === "tasks") await holdTaskParents(trx, auth, values);
  await lockContactChanges(trx, auth, object, values);
  const before = await getRecordForWrite(trx, auth, object, id, "edit");
  if (values.owner_id !== undefined && values.owner_id !== before.owner_id && !hasCapability(auth.permissions, "assign")) throw new AppError("FORBIDDEN");
  for (const f of objects[object].fields)
    if (f.required && values[f.column] === null) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "必填" }]);
  await resolveOptions(trx, object, values, before);
  await assertVisibleRefs(trx, auth, object, values, before);
  await applyCompanyRelationships(trx, auth, object, values, [before], requestId);
  await applyStatusRules(trx, auth, object, values, [before], requestId);
  if (input.custom) {
    const defs = await fieldDefs(trx, object);
    const custom = mergeCustom(defs, before.custom, input.custom, false);
    const touched = Object.fromEntries(Object.keys(input.custom).map((key) => [key, custom[key]]));
    await assertUnique(trx, auth, object, defs, touched, id);
    values.custom = JSON.stringify(custom);
  }
  if (!Object.keys(values).length) return toApi(object, before);
  const after = (await loose(trx)
    .updateTable(objects[object].table)
    .set(addressUpdate(values))
    .where("id", "=", id)
    .returningAll()
    .executeTakeFirstOrThrow()) as RawRow;
  const changes = diff(toApi(object, before), toApi(object, after));
  delete changes.updatedAt;
  if (Object.keys(changes).length) await audit(trx, auth, { action: "record.update", object, recordId: id, changes }, requestId);
  return toApi(object, after);
}
