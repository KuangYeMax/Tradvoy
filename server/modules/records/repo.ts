// 通用记录读写：表名和列名都来自字段登记表（不拼接用户输入）；列表服务端分页、走索引；关联名一次取回（不做 N+1）。
import { sql, type Kysely } from "kysely";
import { objects, type FieldDef } from "../../../shared/objects.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { relatedViewFilter, viewFilter } from "./scope.ts";

// 动态表名只能在这里用；外面拿到的都是登记表里的对象。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const loose = (trx: Trx) => trx as unknown as Kysely<any>;

export type ListQuery = {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  mine?: boolean;
  filter?: Record<string, unknown>;
  custom?: Record<string, unknown>;
};
export type RawRow = Record<string, unknown> & { id: string; owner_id: string; created_by: string; custom: Record<string, unknown> };

const SORTABLE_SYSTEM = new Set(["createdAt", "updatedAt", "name"]);
const camel = (c: string) => c.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase());

export function fieldsOf(object: ObjectKey): Map<string, FieldDef> {
  return new Map(objects[object].fields.map((f) => [f.key, f]));
}

const HIDDEN = new Set(["id", "owner_id", "created_by", "custom", "tenant_id", "deleted_at", "deleted_by"]);
// 列名 → 接口字段名，每类对象只算一次（列表每行每列都要查，热点路径）。
const apiNames = new Map<ObjectKey, Map<string, string>>();
function apiNameOf(object: ObjectKey, column: string): string {
  let m = apiNames.get(object);
  if (!m) apiNames.set(object, (m = new Map(objects[object].fields.map((f) => [f.column, f.key]))));
  let name = m.get(column);
  if (name === undefined) m.set(column, (name = camel(column)));
  return name;
}

export function toApi(object: ObjectKey, r: RawRow): Record<string, unknown> {
  const out: Record<string, unknown> = { id: r.id, ownerId: r.owner_id, createdBy: r.created_by, custom: r.custom ?? {} };
  for (const k in r) {
    if (HIDDEN.has(k)) continue;
    const v = r[k];
    out[apiNameOf(object, k)] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

type Filters = Pick<ListQuery, "q" | "mine" | "filter" | "custom">;

/** 列表、分组计数共用的「可见 + 筛选」条件。 */
function filtered(trx: Trx, auth: Auth, object: ObjectKey, q: Filters) {
  const def = objects[object];
  const fields = fieldsOf(object);
  let base = loose(trx)
    .selectFrom(def.table)
    .where("deleted_at", "is", null)
    .where(viewFilter(auth, object) as never);
  if (q.mine) base = base.where("owner_id", "=", auth.userId);
  if (q.q) base = base.where("name", "ilike", `%${q.q.replace(/[%_\\]/g, "\\$&")}%`);
  for (const [k, v] of Object.entries(q.filter ?? {})) {
    const f = fields.get(k);
    if (!f) throw new AppError("VALIDATION_FAILED", {}, [{ path: `filter.${k}`, message: "不能按这个字段筛选" }]);
    const column = f.relation ? visibleRef(trx, auth, def, f) : f.column;
    base = Array.isArray(v) ? base.where(column, "in", v.length ? v : [null]) : v === null ? base.where(column, "is", null) : base.where(column, "=", v);
  }
  // 自定义字段等值筛选走 GIN（custom @> {...}）
  if (q.custom && Object.keys(q.custom).length) base = base.where(sql<boolean>`custom @> ${JSON.stringify(q.custom)}::jsonb`);
  return base;
}

export async function listRecords(trx: Trx, auth: Auth, object: ObjectKey, q: ListQuery) {
  const fields = fieldsOf(object);
  const base = filtered(trx, auth, object, q);
  const desc = q.sort ? q.sort.startsWith("-") : true;
  const key = q.sort?.replace(/^-/, "") || "updatedAt";
  const col = SORTABLE_SYSTEM.has(key) ? key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) : fields.get(key)?.column;
  if (!col) throw new AppError("VALIDATION_FAILED", {}, [{ path: "sort", message: "不能按这个字段排序" }]);
  // 取页和计数分两条：count(*) OVER () 会把所有命中行（含宽的 custom 列）读出来再排序，1 万行时慢 500 倍；
  // 分开后取页走 (tenant_id, 排序列, id) 索引只读 pageSize 行，计数走仅索引扫描。
  const sortField = fields.get(key);
  const order = sortField?.relation ? visibleRef(trx, auth, objects[object], sortField) : col;
  const offset = (q.page - 1) * q.pageSize;
  const rows = (await base
    .selectAll()
    .orderBy(order, desc ? "desc" : "asc")
    .orderBy("id", desc ? "desc" : "asc")
    .limit(q.pageSize)
    .offset(offset)
    .execute()) as RawRow[];
  const total =
    rows.length > 0 && rows.length < q.pageSize
      ? offset + rows.length
      : Number(((await base.select(sql<string>`count(*)`.as("n")).executeTakeFirst()) as { n: string }).n);
  return { rows, total };
}

const GROUPABLE = new Set(["option", "select", "user", "boolean", "country", "relation"]);

export type GroupAmount = { currency: string | null; amount: string };
export type GroupRow = { value: string | null; count: number; amounts?: GroupAmount[] };

/** 按字段分组计数（看板列头、列表分组）：一条 GROUP BY，走 (tenant_id, 分组列) 索引；商机按币种分别合计金额（不同币种不相加）。 */
export async function groupRecords(trx: Trx, auth: Auth, object: ObjectKey, by: string, q: Filters): Promise<GroupRow[]> {
  const f = fieldsOf(object).get(by);
  if (!f || !GROUPABLE.has(f.type)) throw new AppError("VALIDATION_FAILED", {}, [{ path: "by", message: "不能按这个字段分组" }]);
  const hasAmount = fieldsOf(object).has("amount");
  const value = f.relation ? visibleRef(trx, auth, objects[object], f) : sql.ref(f.column);
  const rows = (await filtered(trx, auth, object, q)
    .select([sql<string | null>`(${value})::text`.as("value"), sql<string>`count(*)`.as("count")])
    .$if(hasAmount, (qb) => qb.select([sql<string | null>`currency`.as("currency"), sql<string | null>`sum(amount)`.as("amount")]).groupBy("currency"))
    .groupBy(f.relation ? "value" : f.column)
    .execute()) as { value: string | null; count: string; currency?: string | null; amount?: string | null }[];
  const out = new Map<string | null, GroupRow>();
  for (const r of rows) {
    let g = out.get(r.value);
    if (!g) out.set(r.value, (g = { value: r.value, count: 0, ...(hasAmount ? { amounts: [] } : {}) }));
    g.count += Number(r.count);
    if (hasAmount && r.amount !== null && r.amount !== undefined) g.amounts!.push({ currency: r.currency ?? null, amount: r.amount });
  }
  return [...out.values()];
}

/** 按关系字段筛选或排序时，使用和响应相同的可见值，不能以隐藏引用参与排序或计数。 */
function visibleRef(trx: Trx, auth: Auth, source: (typeof objects)[ObjectKey], field: FieldDef) {
  const target = field.relation!;
  const col = sql.ref(`${source.table}.${field.column}`);
  const readable = loose(trx)
    .selectFrom(objects[target].table)
    .select("id")
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, target) as never);
  return sql<string | null>`CASE WHEN ${col} IN (${readable}) THEN ${col} END`;
}

export async function getRecord(trx: Trx, object: ObjectKey, id: string, scope: (eb: never) => unknown, lock = false): Promise<RawRow> {
  let qb = loose(trx)
    .selectFrom(objects[object].table)
    .selectAll()
    .where("id", "=", id)
    .where("deleted_at", "is", null)
    .where(scope as never);
  if (lock) qb = qb.forUpdate();
  const row = (await qb.executeTakeFirst()) as RawRow | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

export type RefColumn = { column: string; key: string; target: ObjectKey };
const LEAD_LINKS: RefColumn[] = [
  { column: "converted_company_id", key: "convertedCompanyId", target: "companies" },
  { column: "converted_contact_id", key: "convertedContactId", target: "contacts" },
  { column: "converted_opportunity_id", key: "convertedOpportunityId", target: "opportunities" },
];
/** 指向别的记录的列（关联字段 + 线索转化去向）：对外输出一律按查看人对目标对象的权限裁剪（P-12）。 */
export function refColumns(object: ObjectKey): RefColumn[] {
  const rel = objects[object].fields.filter((f) => f.type === "relation" && f.relation).map((f) => ({ column: f.column, key: f.key, target: f.relation! }));
  return object === "leads" ? [...rel, ...LEAD_LINKS] : rel;
}

/** 列表里要显示的关联名称：负责人、选项、关联记录，一次 IN 查询各取一遍。关联记录的名字按看的人对目标对象的可见范围裁剪。 */
export async function labelsFor(trx: Trx, auth: Auth, object: ObjectKey, rows: RawRow[]): Promise<Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, string>> = { users: {}, options: {}, records: {} };
  const ids = (cols: string[]) => [...new Set(rows.flatMap((r) => cols.map((c) => r[c] as string | null)).filter((x): x is string => Boolean(x)))];
  const fields = objects[object].fields;
  const userIds = ids(["owner_id", "created_by", ...fields.filter((f) => f.type === "user").map((f) => f.column)]);
  const optionIds = ids(fields.filter((f) => f.type === "option").map((f) => f.column));
  // 负责人和选项名合成一条查询（少一次往返）
  if (userIds.length || optionIds.length) {
    const found = await sql<{ kind: "u" | "o"; id: string; label: string }>`
      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY(${userIds}::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY(${optionIds}::uuid[])`.execute(trx);
    for (const r of found.rows) (r.kind === "u" ? out.users : out.options)[r.id] = r.label;
  }
  const byTarget = new Map<ObjectKey, string[]>();
  for (const r of refColumns(object)) (byTarget.get(r.target) ?? byTarget.set(r.target, []).get(r.target)!).push(r.column);
  for (const [target, cols] of byTarget) Object.assign(out.records, await visibleNames(trx, auth, target, ids(cols)));
  return out;
}

/** 关联目标使用与直接访问相同的当前用户权限。 */
export async function visibleNames(trx: Trx, auth: Auth, target: ObjectKey, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await loose(trx)
    .selectFrom(objects[target].table)
    .select(["id", "name"])
    .where("id", "in", ids)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, target) as never)
    .execute();
  return Object.fromEntries((rows as { id: string; name: string }[]).map((r) => [r.id, r.name]));
}

/** 接口契约：看的人无权查看（或已删除）的关联记录，引用本身也不返回（置 null），只露出存在与否都不行。 */
export function hideInvisibleRefs(object: ObjectKey, rows: RawRow[], records: Record<string, string>): RawRow[] {
  const cols = refColumns(object).map((r) => r.column);
  if (!cols.length) return rows;
  return rows.map((r) => {
    const out = { ...r };
    for (const c of cols) if (out[c] && !(String(out[c]) in records)) out[c] = null;
    return out;
  });
}
