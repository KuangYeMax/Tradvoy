import type { SnapshotCount } from "./snapshot-count.ts";
// 通用记录读写：表名和列名都来自字段登记表（不拼接用户输入）；列表服务端分页、走索引；关联名一次取回（不做 N+1）。
import { sql, type Kysely, type SqlBool } from "kysely";
import { objects, type FieldDef } from "../../../shared/objects.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { canReadAll, listViewFilter, opFilter, relatedViewFilter, viewFilter } from "./scope.ts";
import { companyCountCache, companyKeysCache, MAX_COMPANY_WORD_KEYS } from "./company-word-cache.ts";
import { recordWordSearch } from "./record-word-search.ts";
import { relatedCompanySearch } from "./related-company-search.ts";
import { contactWordSearch } from "./contact-word-search.ts";
import { contactSearch } from "./contact-search.ts";
import { indexableName, MAX_LATERAL_OPPORTUNITY_MATCHES, nameGram, namePattern } from "./name-search.ts";
import { opportunitySourceCount, searchedStageTotals, shareRelatedStageTotals, stageRead, stageTotals, type RelatedStageRow } from "./opportunity-read.ts";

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

const MAX_LATERAL_LEAD_MATCHES = 512;
const MAX_LATERAL_SHORT_WORD_MATCHES = 256;
const SORTABLE_SYSTEM = new Set(["createdAt", "updatedAt", "name"]);
const camel = (c: string) => c.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase());

export function fieldsOf(object: ObjectKey): Map<string, FieldDef> {
  return new Map(objects[object].fields.map((f) => [f.key, f]));
}

const HIDDEN = new Set(["id", "owner_id", "created_by", "custom", "tenant_id", "deleted_at", "deleted_by", "rule_email_key", "rule_city_present"]);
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

/** 列表与分组共用可见范围和筛选；命中快速候选仍以原条件校验。 */
async function filtered(trx: Trx, auth: Auth, object: ObjectKey, q: Filters) {
  const def = objects[object];
  const fields = fieldsOf(object);
  const telephone = q.q ? contactSearch(object, q.q) : undefined;
  const linked = q.q && !telephone ? (object === "contacts" ? contactWordSearch(trx, auth, q.q) : relatedCompanySearch(trx, auth, object, q.q)) : undefined;
  let base = loose(trx)
    .selectFrom(def.table)
    .where("deleted_at", "is", null)
    .where(linked && object === "opportunities" && canReadAll(auth, object) ? sql<boolean>`true` : (listViewFilter(auth, object) as never));
  if (q.mine) base = base.where("owner_id", "=", auth.userId);
  const ownWords = q.q && !telephone && (object === "leads" || object === "companies") ? await recordWordSearch(trx, auth, object, q.q) : undefined;
  let lookup = telephone ?? linked ?? ownWords;
  if (object === "companies" && ownWords) {
    if (ownWords.companyNarrow) {
      if (ownWords.shortOnly) lookup = { ...ownWords, exact: sql<SqlBool>`true` };
    } else {
      lookup = undefined;
      base = base.where("id", "in", sql`(SELECT record_id FROM ${ownWords.candidates} AS company_hits)`);
      if (!ownWords.shortOnly) base = base.where(ownWords.exact);
    }
  } else if (ownWords?.shortOnly) {
    // 短词完整等于派生键。稀疏结果按主键回表；热门词通过有序列表和索引半连接读取。
    const observed = await sql<{ n: string }>`
      SELECT count(*) AS n FROM (SELECT 1 FROM ${ownWords.candidates} AS hits LIMIT ${MAX_LATERAL_SHORT_WORD_MATCHES + 1}) cap
    `.execute(trx);
    if (Number(observed.rows[0]?.n) <= MAX_LATERAL_SHORT_WORD_MATCHES) {
      lookup = { ...ownWords, exact: sql<SqlBool>`true` };
    } else {
      lookup = undefined;
      base = base.where("id", "in", sql`(SELECT record_id FROM ${ownWords.candidates} AS short_hits)`);
    }
  }
  if (lookup) base = base.where(lookup.exact);
  else if (q.q && object === "companies") {
    if (!ownWords) base = base.where(sql<SqlBool>`false`);
  } else if (q.q && !ownWords?.shortOnly) {
    if (object === "leads" && indexableName(q.q)) {
      base = base.where("id", "in", sql`(SELECT lead_id FROM app.lead_name_grams WHERE gram = ${nameGram(q.q)})`);
    }
    base = base.where("name", "ilike", namePattern(q.q));
  }
  for (const [k, v] of Object.entries(q.filter ?? {})) {
    const f = fields.get(k);
    if (!f) throw new AppError("VALIDATION_FAILED", {}, [{ path: `filter.${k}`, message: "不能按这个字段筛选" }]);
    const column = f.relation ? visibleRef(trx, auth, def, f) : f.column;
    base = Array.isArray(v) ? base.where(column, "in", v.length ? v : [null]) : v === null ? base.where(column, "is", null) : base.where(column, "=", v);
  }
  const customTerms = Object.entries(q.custom ?? {});
  let customLookup: { field: string; term: string } | undefined;
  if (customTerms.length) {
    const [field, value] = customTerms[0];
    if (
      object === "leads" &&
      customTerms.length === 1 &&
      Buffer.byteLength(field) <= 128 &&
      (value === null || ["string", "number", "boolean"].includes(typeof value))
    ) {
      customLookup = { field, term: JSON.stringify(value) };
    }
    // 摘要相同只是候选，仍以原 JSONB 条件为准；多条件或复杂值保持原路径。
    base = base.where(sql<boolean>`custom @> ${JSON.stringify(q.custom)}::jsonb`);
  }
  if (lookup) {
    // 由租户索引取得候选，逐条按主键回表；内层保留精确匹配、软删、权限及其它筛选。
    const matched = base
      .whereRef(`${def.table}.tenant_id`, "=", "lookup_seed.tenant_id")
      .whereRef(`${def.table}.id`, "=", "lookup_seed.record_id")
      .selectAll()
      .offset(0)
      .as("lookup_record");
    return {
      base: loose(trx)
        .selectFrom(sql`${lookup.candidates}`.as("lookup_seed"))
        .innerJoinLateral(matched, (j) => j.onTrue()) as unknown as typeof base,
      lookup: true,
      companyWords: object === "companies" && Boolean(ownWords),
    };
  }
  return { base, customLookup, lookup: false, companyWords: object === "companies" && Boolean(ownWords) };
}

async function smallOpportunitySearch(trx: Trx, auth: Auth, term: string | undefined, base: Awaited<ReturnType<typeof filtered>>["base"]) {
  if (!auth.tenantId || !term || !indexableName(term)) return;
  // 对短词或热门词不强制逐行回表。小候选才走主键，行权限和原 ILIKE 仍在内层。
  const seeds = loose(trx)
    .selectFrom("app.opportunity_name_grams")
    .select("opportunity_id")
    .where("tenant_id", "=", auth.tenantId)
    .where("gram", "=", nameGram(term));
  const probe = await loose(trx)
    .selectFrom(seeds.limit(MAX_LATERAL_OPPORTUNITY_MATCHES + 1).as("opportunity_candidates"))
    .select(sql<number>`count(*)`.as("n"))
    .executeTakeFirstOrThrow();
  if (Number(probe.n) > MAX_LATERAL_OPPORTUNITY_MATCHES) return;
  const matches = base.whereRef("app.opportunities.id", "=", "search_seeds.opportunity_id").selectAll().offset(0).as("matched_record");
  return loose(trx)
    .selectFrom(seeds.as("search_seeds"))
    .innerJoinLateral(matches, (join) => join.onTrue());
}

export async function listRecords(trx: Trx, auth: Auth, object: ObjectKey, q: ListQuery, snapshotCount?: SnapshotCount) {
  const def = objects[object];
  const fields = fieldsOf(object);
  const { base: initial, customLookup, lookup, companyWords } = await filtered(trx, auth, object, q);
  let base = initial;
  const desc = q.sort ? q.sort.startsWith("-") : true;
  const key = q.sort?.replace(/^-/, "") || "updatedAt";
  const col = SORTABLE_SYSTEM.has(key) ? key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) : fields.get(key)?.column;
  if (!col) throw new AppError("VALIDATION_FAILED", {}, [{ path: "sort", message: "不能按这个字段排序" }]);
  // 取页和计数分两条：count(*) OVER () 会把所有命中行（含宽的 custom 列）读出来再排序，1 万行时慢 500 倍；
  // 分开后取页走 (tenant_id, 排序列, id) 索引只读 pageSize 行，计数走仅索引扫描。
  const sortField = fields.get(key);
  const scopedLeads = object === "leads" && auth.rules?.some((r) => r.object === "leads" && r.ops.view);
  let candidateMatch = false;
  if (customLookup && auth.tenantId) {
    const { field, term } = customLookup;
    const seeds = loose(trx)
      .selectFrom("app.lead_custom_filter_terms")
      .select("lead_id")
      .where("tenant_id", "=", auth.tenantId)
      .where("field_key", "=", field)
      .where("term", "=", sql`app.lead_custom_term(${term}::jsonb)`);
    const probeQuery =
      scopedLeads && !sortField?.relation
        ? loose(trx)
            .selectFrom(seeds.limit(MAX_LATERAL_LEAD_MATCHES + 1).as("lead_candidates"))
            .select(sql<number>`count(*)`.as("n"))
        : undefined;
    const probeCount = probeQuery ? async () => Number((await probeQuery.executeTakeFirstOrThrow()).n) : undefined;
    const probe = probeQuery && probeCount ? await (snapshotCount ? snapshotCount.read(trx, auth, probeQuery.compile(), probeCount) : probeCount()) : undefined;
    if (probe !== undefined && probe <= MAX_LATERAL_LEAD_MATCHES) {
      // 少量索引候选逐条按主键回表；权限及精确 JSONB 比较仍在原谓词内。
      // OFFSET 0 防止规划器把内查拉平为公司宽表扫描；热点值保持普通半连接。
      const record = base.whereRef(`${def.table}.id`, "=", "search_seeds.lead_id").selectAll().offset(0).as("matched_record");
      candidateMatch = true;
      base = loose(trx)
        .selectFrom(seeds.as("search_seeds"))
        .innerJoinLateral(record, (join) => join.onTrue());
    } else {
      base = base.where("id", "in", seeds);
    }
  }
  if (object === "opportunities" && !lookup && !sortField?.relation) {
    const search = await smallOpportunitySearch(trx, auth, q.q, base);
    if (search) {
      base = search;
      candidateMatch = true;
    }
  }
  const companyTeam = !q.mine && !Object.keys(q.filter ?? {}).length && !Object.keys(q.custom ?? {}).length;
  let companyKnown: number | undefined;
  let lookupRow = lookup;
  if (companyWords && lookup && auth.tenantId && !sortField?.relation) {
    const keysQuery = base.select("lookup_record.id").limit(MAX_COMPANY_WORD_KEYS + 1);
    const keys = await companyKeysCache.get(trx, auth, keysQuery.compile(), async () => (await keysQuery.execute()).map((r) => r.id as string), companyTeam);
    if (keys.length <= MAX_COMPANY_WORD_KEYS) {
      // 覆盖的只是在本读取快照里的精确命中；读取记录和标签时仍验证当前权限与 RLS。
      companyKnown = keys.length;
      lookupRow = false;
      base = loose(trx)
        .selectFrom(def.table)
        .where("tenant_id", "=", auth.tenantId)
        .where("deleted_at", "is", null)
        .where(listViewFilter(auth, object) as never)
        .where("id", "=", sql`ANY(${keys}::uuid[])`);
    }
  }
  const order = sortField?.relation ? visibleRef(trx, auth, def, sortField, lookupRow ? "lookup_record" : undefined) : col;
  const offset = (q.page - 1) * q.pageSize;
  const countQuery = base.select(sql<string>`count(*)`.as("n"));
  const runCount = async () => Number(((await countQuery.executeTakeFirst()) as { n: string }).n);
  const count = () => (companyWords ? companyCountCache.get(trx, auth, countQuery.compile(), runCount, companyTeam) : runCount());
  // 只有确实挂了范围规则的线索查询才需要复用精确计数。关联标签和权限仍逐请求验证。
  const reuse = snapshotCount && scopedLeads;
  const sourceView = object === "opportunities" ? stageRead(auth, q) : undefined;
  const known =
    companyKnown ??
    (sourceView
      ? await opportunitySourceCount(trx, sourceView)
      : reuse
        ? await snapshotCount.read(trx, auth, countQuery.compile(), count)
        : companyWords && offset > 0
          ? await count()
          : undefined);
  if (known !== undefined && offset >= known) return { rows: [] as RawRow[], total: known };
  const limit = known === undefined ? q.pageSize : Math.min(q.pageSize, known - offset);
  const reverse = known !== undefined && known - offset - limit < offset;
  const direction = desc !== reverse ? "desc" : "asc";
  const rows = (await (lookupRow ? base.selectAll("lookup_record") : candidateMatch ? base.selectAll("matched_record") : base.selectAll())
    .orderBy(order, direction)
    .orderBy("id", direction)
    .limit(limit)
    .offset(reverse ? known - offset - limit : offset)
    .execute()) as RawRow[];
  if (reverse) rows.reverse();
  const total = known ?? (rows.length > 0 && rows.length < q.pageSize ? offset + rows.length : await count());
  return { rows, total };
}

const GROUPABLE = new Set(["option", "select", "user", "boolean", "country", "relation"]);

export type GroupAmount = { currency: string | null; amount: string };
export type GroupRow = { value: string | null; count: number; amounts?: GroupAmount[] };

/** 按字段分组计数（看板列头、列表分组）：一条 GROUP BY，走 (tenant_id, 分组列) 索引；商机按币种分别合计金额（不同币种不相加）。 */
export async function groupRecords(trx: Trx, auth: Auth, object: ObjectKey, by: string, q: Filters): Promise<GroupRow[]> {
  const f = fieldsOf(object).get(by);
  if (!f || !GROUPABLE.has(f.type)) throw new AppError("VALIDATION_FAILED", {}, [{ path: "by", message: "不能按这个字段分组" }]);
  const stageView = object === "opportunities" && by === "stageId" ? stageRead(auth, q) : undefined;
  if (stageView) return collectGroups(await stageTotals(trx, stageView), true);
  const { base, lookup } = await filtered(trx, auth, object, q);
  if (
    !lookup &&
    object === "opportunities" &&
    by === "stageId" &&
    auth.tenantId &&
    q.q &&
    indexableName(q.q) &&
    !q.mine &&
    !Object.keys(q.filter ?? {}).length &&
    !Object.keys(q.custom ?? {}).length &&
    canReadAll(auth, object)
  ) {
    return collectGroups(await searchedStageTotals(trx, auth, q.q, namePattern(q.q)), true);
  }
  const hasAmount = fieldsOf(object).has("amount");
  // 隐藏的关联在数据库里就并入空组，不把原始标识符传出。
  const value = f.relation ? visibleRef(trx, auth, objects[object], f, lookup ? "lookup_record" : undefined) : sql.ref(f.column);
  const search = !lookup && object === "opportunities" && !f.relation ? await smallOpportunitySearch(trx, auth, q.q, base) : undefined;
  const aggregate = (search ?? base)
    .select([sql<string | null>`(${value})::text`.as("value"), sql<string>`count(*)`.as("count")])
    .$if(hasAmount, (qb) => qb.select([sql<string | null>`currency`.as("currency"), sql<string | null>`sum(amount)`.as("amount")]).groupBy("currency"))
    .groupBy(sql`1`);
  const read = async () => (await aggregate.execute()) as RelatedStageRow[];
  const rows =
    lookup && object === "opportunities" && by === "stageId" && !q.mine ? await shareRelatedStageTotals(trx, auth, aggregate.compile(), read) : await read();
  return collectGroups(rows, hasAmount);
}

function collectGroups(
  rows: { value: string | null; count: string | number; currency?: string | null; amount?: string | null }[],
  hasAmount: boolean,
): GroupRow[] {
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
function visibleRef(trx: Trx, auth: Auth, source: (typeof objects)[ObjectKey], field: FieldDef, qualifier = source.table) {
  const target = field.relation!;
  const col = sql.ref(`${qualifier}.${field.column}`);
  const readable = loose(trx)
    .selectFrom(objects[target].table)
    .select("id")
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, target) as never);
  return sql<string | null>`CASE WHEN ${col} IN (${readable}) THEN ${col} END`;
}

function recordById(trx: Trx, object: ObjectKey, id: string, scope: (eb: never) => unknown) {
  return loose(trx)
    .selectFrom(objects[object].table)
    .selectAll()
    .where("id", "=", id)
    .where("deleted_at", "is", null)
    .where(scope as never);
}

export async function getRecord(trx: Trx, object: ObjectKey, id: string, scope: (eb: never) => unknown, lock = false): Promise<RawRow> {
  const qb = recordById(trx, object, id, scope).$if(lock, (query) => query.forUpdate());
  const row = (await qb.executeTakeFirst()) as RawRow | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** 读与写用同一数据库谓词（包括 citext 和数据库排序规则），在锁定的记录上判断。 */
export async function getRecordForWrite(trx: Trx, auth: Auth, object: ObjectKey, id: string, op: "edit" | "delete", lock = true): Promise<RawRow> {
  const allowed = opFilter(auth, object, op, "empty");
  const result = (await recordById(trx, object, id, viewFilter(auth, object) as never)
    .select((eb) => sql<boolean>`${allowed(eb as never)}`.as("rule_allows_write"))
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst()) as (RawRow & { rule_allows_write: boolean | null }) | undefined;
  if (!result) throw new AppError("NOT_FOUND");
  const { rule_allows_write: allowedWrite, ...row } = result;
  if (allowedWrite !== true) throw new AppError("FORBIDDEN");
  return row as RawRow;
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
  const lookup = [];
  if (userIds.length) lookup.push(sql`SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY(${userIds}::uuid[])`);
  if (optionIds.length)
    lookup.push(sql`SELECT 'o' AS kind, id, coalesce(nullif(label, ''), key) AS label FROM app.options WHERE id = ANY(${optionIds}::uuid[])`);
  const byTarget = new Map<ObjectKey, string[]>();
  for (const r of refColumns(object)) (byTarget.get(r.target) ?? byTarget.set(r.target, []).get(r.target)!).push(r.column);
  for (const [target, cols] of byTarget) {
    const selected = ids(cols);
    if (selected.length) lookup.push(sql`SELECT 'r' AS kind, id, name AS label FROM (${visibleNameQuery(trx, auth, target, selected)}) visible`);
  }
  if (lookup.length) {
    const found = await sql<{ kind: "u" | "o" | "r"; id: string; label: string }>`${sql.join(lookup, sql` UNION ALL `)}`.execute(trx);
    for (const r of found.rows) (r.kind === "u" ? out.users : r.kind === "o" ? out.options : out.records)[r.id] = r.label;
  }
  return out;
}

/** 关联目标使用与直接访问相同的当前用户权限。 */
function visibleNameQuery(trx: Trx, auth: Auth, target: ObjectKey, ids: string[]) {
  return loose(trx)
    .selectFrom(objects[target].table)
    .select(["id", "name"])
    .where("id", "in", ids)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, target) as never);
}
export async function visibleNames(trx: Trx, auth: Auth, target: ObjectKey, ids: string[], holdForLink = false): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await visibleNameQuery(trx, auth, target, ids)
    // C-15：目标仍有效才锁。与删除的 FOR UPDATE 互斥，直到关联写入所在事务结束。
    .$if(holdForLink, (qb) => qb.orderBy("id").forKeyShare())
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
