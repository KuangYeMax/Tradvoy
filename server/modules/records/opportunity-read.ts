import { sql, type CompiledQuery } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { SnapshotAggregate } from "./snapshot-count.ts";
import { canReadAll } from "./scope.ts";
import { MAX_LATERAL_OPPORTUNITY_MATCHES, nameGram } from "./name-search.ts";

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

type SearchedRow = { value: string; count: number; currency: string; amount: string | null };
class TeamSearchTotals extends SnapshotAggregate<SearchedRow[]> {
  async share(trx: Trx, tenant: string, run: ReturnType<typeof sql<SearchedRow>>) {
    const query = run.compile(trx);
    return this.readInScope(trx, tenant, ["all-opportunity-stage-search"], query, async () => (await run.execute(trx)).rows);
  }
}
const teamSearchTotals = new TeamSearchTotals();

/** 先限量物化索引命中，再执行实际聚合；宽结果切回原查询，不截断命中。 */
export async function searchedStageTotals(trx: Trx, auth: Auth, term: string, pattern: string) {
  const tenant = auth.tenantId;
  // 原查询只涉及商机且其 RLS 只依赖租户。仅在本次已确认完全相同的可见集合时共享纯合计；
  // 不共享授权、记录或关联名称，搜索条件和 MVCC 快照任一有变化即重新计算。
  if (!tenant || !canReadAll(auth, "opportunities")) throw new Error("商机团队汇总要求完整查看范围");
  return teamSearchTotals.share(
    trx,
    tenant,
    sql<SearchedRow>`
      WITH candidates AS MATERIALIZED (
        SELECT opportunity_id
        FROM app.opportunity_name_grams
        WHERE tenant_id = ${tenant} AND gram = ${nameGram(term)}
        LIMIT ${MAX_LATERAL_OPPORTUNITY_MATCHES + 1}
      ), size AS (SELECT count(*) AS n FROM candidates), matches AS (
        SELECT o.stage_id, o.currency, o.amount
        FROM candidates c
        JOIN LATERAL (
          SELECT stage_id, currency, amount FROM app.opportunities
          WHERE tenant_id = ${tenant} AND id = c.opportunity_id AND deleted_at IS NULL AND name ILIKE ${pattern}
          OFFSET 0
        ) o ON true
        WHERE (SELECT n FROM size) <= ${MAX_LATERAL_OPPORTUNITY_MATCHES}
        UNION ALL
        SELECT o.stage_id, o.currency, o.amount
        FROM app.opportunities o
        WHERE (SELECT n FROM size) > ${MAX_LATERAL_OPPORTUNITY_MATCHES} AND o.tenant_id = ${tenant} AND o.deleted_at IS NULL AND o.name ILIKE ${pattern}
      )
      SELECT stage_id::text AS value, count(*) AS count, currency, sum(amount) AS amount
      FROM matches GROUP BY stage_id, currency
    `,
  );
}

export type RelatedStageRow = { value: string | null; count: string | number; currency?: string | null; amount?: string | null };
class RelatedTeamStageTotals extends SnapshotAggregate<RelatedStageRow[]> {
  share(trx: Trx, tenant: string, compiled: CompiledQuery, run: () => Promise<RelatedStageRow[]>) {
    return this.readInScope(trx, tenant, ["all-opportunity-stage-search-with-company"], compiled, run);
  }
}
const relatedTeamStageTotals = new RelatedTeamStageTotals();

export function shareRelatedStageTotals(trx: Trx, auth: Auth, compiled: CompiledQuery, run: () => Promise<RelatedStageRow[]>) {
  // 同租户和数据库快照也不够：商机与被搜索的公司两者都必须完全可见。
  if (!auth.tenantId || !canReadAll(auth, "opportunities") || !canReadAll(auth, "companies")) return run();
  return relatedTeamStageTotals.share(trx, auth.tenantId, compiled, run);
}
