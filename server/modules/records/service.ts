// 记录的新建 / 修改 / 删除：权限、默认值、选项归属、自定义字段、变更留痕都在一个事务里完成。
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import { hasCapability, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { audit, diff } from "../audit/audit.ts";
import { mergeCustom, type FieldDefRow } from "../custom-fields/values.ts";
import { assertCanCreate, assertCanDelete, assertCanEdit, viewFilter } from "./scope.ts";
import { getRecord, loose, toApi, type RawRow } from "./repo.ts";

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
async function resolveOptions(trx: Trx, object: ObjectKey, values: Record<string, unknown>, before: RawRow | null): Promise<void> {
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

function toColumns(object: ObjectKey, input: Input): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of objects[object].fields) if (input[f.key] !== undefined) out[f.column] = input[f.key];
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
  for (const d of defs.filter((x) => x.unique_value && custom[x.key] !== undefined)) {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`uniq:${auth.tenantId}:${object}:${d.key}`}))`.execute(trx);
    let q = loose(trx)
      .selectFrom(objects[object].table)
      .select("id")
      .where("deleted_at", "is", null)
      // 包含条件供已有 GIN 索引筛候选；唯一值必须比较整个字段，而不是数组的子集。
      .where(sql<boolean>`custom @> ${JSON.stringify({ [d.key]: custom[d.key] })}::jsonb`)
      .where(sql<boolean>`(custom -> ${d.key}::text) = ${JSON.stringify(custom[d.key])}::jsonb`);
    if (selfId) q = q.where("id", "<>", selfId);
    if (await q.executeTakeFirst()) throw new AppError("CONFLICT", { field: d.name });
  }
}

export async function createRecord(trx: Trx, auth: TenantAuth, object: ObjectKey, input: Input, requestId: string) {
  assertCanCreate(auth, object);
  const values = toColumns(object, input);
  values.owner_id ??= auth.userId;
  if (values.owner_id !== auth.userId && !hasCapability(auth.permissions, "assign")) throw new AppError("FORBIDDEN");
  if (object === "opportunities" && !values.currency) {
    values.currency = (await trx.selectFrom("app.tenants").select("currency").executeTakeFirstOrThrow()).currency; // S-01 默认币种
  }
  await resolveOptions(trx, object, values, null);
  const defs = await fieldDefs(trx, object);
  const custom = mergeCustom(defs, {}, input.custom, true);
  await assertUnique(trx, auth, object, defs, custom, null);
  const row = (await loose(trx)
    .insertInto(objects[object].table)
    .values({ ...values, tenant_id: auth.tenantId, created_by: auth.userId, custom: JSON.stringify(custom) })
    .returningAll()
    .executeTakeFirstOrThrow()) as RawRow;
  await audit(trx, auth, { action: "record.create", object, recordId: row.id, changes: { ...input } }, requestId);
  return toApi(object, row);
}

export async function updateRecord(trx: Trx, auth: TenantAuth, object: ObjectKey, id: string, input: Input, requestId: string) {
  const before = await getRecord(trx, object, id, viewFilter(auth, object) as never, true);
  assertCanEdit(auth, object, before);
  const values = toColumns(object, input);
  if (values.owner_id !== undefined && values.owner_id !== before.owner_id && !hasCapability(auth.permissions, "assign")) throw new AppError("FORBIDDEN");
  for (const f of objects[object].fields)
    if (f.required && values[f.column] === null) throw new AppError("VALIDATION_FAILED", {}, [{ path: f.key, message: "必填" }]);
  await resolveOptions(trx, object, values, before);
  if (input.custom) {
    const defs = await fieldDefs(trx, object);
    const custom = mergeCustom(defs, before.custom, input.custom, false);
    const touched = Object.fromEntries(Object.keys(input.custom).map((key) => [key, custom[key]]));
    await assertUnique(trx, auth, object, defs, touched, id);
    values.custom = JSON.stringify(custom);
  }
  if (!Object.keys(values).length) return toApi(object, before);
  const after = (await loose(trx).updateTable(objects[object].table).set(values).where("id", "=", id).returningAll().executeTakeFirstOrThrow()) as RawRow;
  const changes = diff(toApi(object, before), toApi(object, after));
  delete changes.updatedAt;
  if (Object.keys(changes).length) await audit(trx, auth, { action: "record.update", object, recordId: id, changes }, requestId);
  return toApi(object, after);
}

/** 删除 = 放进回收站（软删除，DQ-01 底层）。连带规则（R-13）随各对象在 M1 补齐。 */
export async function deleteRecord(trx: Trx, auth: TenantAuth, object: ObjectKey, id: string, requestId: string): Promise<void> {
  const row = await getRecord(trx, object, id, viewFilter(auth, object) as never, true);
  assertCanDelete(auth, object, row);
  await loose(trx)
    .updateTable(objects[object].table)
    .set({ deleted_at: sql`now()`, deleted_by: auth.userId })
    .where("id", "=", id)
    .execute();
  await audit(trx, auth, { action: "record.delete", object, recordId: id }, requestId);
}
