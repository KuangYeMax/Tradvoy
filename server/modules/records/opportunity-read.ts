import { sql, type CompiledQuery } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { SnapshotAggregate } from "./snapshot-count.ts";
import { canReadAll } from "./scope.ts";
import { indexableName, MAX_LATERAL_OPPORTUNITY_MATCHES, nameGram, namePattern } from "./name-search.ts";

type Filters = { q?: string; mine?: boolean; filter?: Record<string, unknown>; custom?: Record<string, unknown> };

export type StageRead = { tenant: string; sources: string[] | null };
export function stageRead(auth: Auth, q: Filters): StageRead | undefined {
  if (!auth.tenantId || q.mine || q.q || Object.keys(q.custom ?? {}).length) return;
  const keys = Object.keys(q.filter ?? {});
  if (keys.length > 1 || (keys.length && keys[0] !== "source")) return;
  const input = q.filter?.source;
  const values = !keys.length ? null : Array.isArray(input) ? input : [input];
  if (values?.some((v) => typeof v !== "string" && v !== null)) return;
  if (!canReadAll(auth, "opportunities")) return;
  // source 在原表非空，原 WHERE IN 的 null 项不匹配；去重不改变列表语义。
  return { tenant: auth.tenantId, sources: values === null ? null : [...new Set(values.filter((v): v is string => typeof v === "string"))] };
}

const scope = ({ tenant, sources }: StageRead) => sql`tenant_id = ${tenant} ${sources === null ? sql`` : sql`AND source = ANY(${sources}::text[])`}`;

export async function stageTotals(trx: Trx, view: StageRead) {
  return (
    await sql<{ value: string; count: string; currency: string; amount: string | null }>`
      SELECT stage_id::text AS value, sum(record_count) AS count, currency,
             CASE WHEN sum(amount_count) > 0 THEN sum(amount_total) END AS amount
      FROM app.opportunity_stage_totals WHERE ${scope(view)}
      GROUP BY stage_id, currency
    `.execute(trx)
  ).rows;
}

export async function opportunitySourceCount(trx: Trx, view: StageRead): Promise<number> {
  const result = await sql<{ n: string }>`SELECT coalesce(sum(record_count), 0) AS n FROM app.opportunity_stage_totals WHERE ${scope(view)}`.execute(trx);
  return Number(result.rows[0]!.n);
}

/** 只有本次明确能看公司全部商机、没有附加过滤时才共享搜索的精确聚合。 */
export function teamOpportunitySearch(auth: Auth, q: Filters) {
  if (!auth.tenantId || !q.q || q.mine || Object.keys(q.filter ?? {}).length || Object.keys(q.custom ?? {}).length) return;
  if (canReadAll(auth, "opportunities")) return { tenant: auth.tenantId, term: q.q };
}

type TeamSearch = NonNullable<ReturnType<typeof teamOpportunitySearch>>;
type SearchedRow = { value: string; count: number; currency: string; amount: string | null };
class TeamSearchAggregate<T> extends SnapshotAggregate<T> {
  share(trx: Trx, tenant: string, kind: "count" | "stage", query: CompiledQuery, compute: () => Promise<T>) {
    return this.readInScope(trx, tenant, ["opportunity-search", kind], query, compute);
  }
}
const teamSearchTotals = new TeamSearchAggregate<SearchedRow[]>();
const teamSearchCounts = new TeamSearchAggregate<number>();

export function searchedOpportunityCount(trx: Trx, view: TeamSearch, query: CompiledQuery, compute: () => Promise<number>) {
  return teamSearchCounts.share(trx, view.tenant, "count", query, compute);
}

/** 短词保持原精确聚合；三字候选超过上限时也不截断。只在相同租户、SQL 与数据库可见快照复用。 */
export async function searchedStageTotals(trx: Trx, { tenant, term }: TeamSearch) {
  const pattern = namePattern(term);
  const direct = sql`SELECT stage_id, currency, amount FROM app.opportunities
    WHERE tenant_id = ${tenant} AND deleted_at IS NULL AND name ILIKE ${pattern}`;
  const candidates = sql`
    WITH candidates AS MATERIALIZED (
      SELECT opportunity_id FROM app.opportunity_name_grams
      WHERE tenant_id = ${tenant} AND gram = ${nameGram(term)}
      LIMIT ${MAX_LATERAL_OPPORTUNITY_MATCHES + 1}
    ), size AS (SELECT count(*) AS n FROM candidates)`;
  const useCandidates = indexableName(term);
  const matches = useCandidates
    ? sql`
      SELECT o.stage_id, o.currency, o.amount
      FROM candidates c
      JOIN LATERAL (
        SELECT stage_id, currency, amount FROM app.opportunities
        WHERE tenant_id = ${tenant} AND id = c.opportunity_id AND deleted_at IS NULL AND name ILIKE ${pattern}
        OFFSET 0
      ) o ON true
      WHERE (SELECT n FROM size) <= ${MAX_LATERAL_OPPORTUNITY_MATCHES}
      UNION ALL
      SELECT wide.* FROM (${direct}) wide WHERE (SELECT n FROM size) > ${MAX_LATERAL_OPPORTUNITY_MATCHES}`
    : direct;
  const run = sql<SearchedRow>`
    ${useCandidates ? candidates : sql``}
    SELECT stage_id::text AS value, count(*) AS count, currency, sum(amount) AS amount
    FROM (${matches}) matches GROUP BY stage_id, currency`;
  return teamSearchTotals.share(trx, tenant, "stage", run.compile(trx), async () => (await run.execute(trx)).rows);
}
