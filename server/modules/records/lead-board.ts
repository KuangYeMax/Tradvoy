import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql, type CompiledQuery } from "kysely";
import { inTenant, type Trx } from "../../db/tx.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv, Auth } from "../../http/env.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import type { Deps } from "../deps.ts";
import { canReadAll, listViewFilter } from "./scope.ts";
import { SnapshotAggregate } from "./snapshot-count.ts";

const PAGE_SIZE = 20;
const MAX_COLUMNS = 24;

type Count = { status: string | null; count: string; total: number };
class BoardCountCache extends SnapshotAggregate<Count[]> {
  team(trx: Trx, tenantId: string, query: CompiledQuery, read: () => Promise<Count[]>) {
    return this.readInScope(trx, tenantId, ["initial-full-team-lead-counts"], query, read);
  }
}

const countCache = new BoardCountCache();
const card = z.object({
  id: z.uuid(),
  name: z.string(),
  company: z.string().nullable(),
  ownerId: z.uuid(),
  updatedAt: z.string(),
});
const result = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("fallback") }),
  z.object({
    mode: z.literal("batch"),
    pageSize: z.literal(PAGE_SIZE),
    total: z.number().int().nonnegative(),
    columns: z.array(z.object({ id: z.uuid(), count: z.number().int().nonnegative(), cards: z.array(card) })),
    users: z.record(z.string(), z.string()),
  }),
]);
type Output = z.infer<typeof result>;

async function readBoard(trx: Trx, auth: Auth): Promise<Output> {
  // 每个数据读取沿用同一请求事务的可见范围，不信任客户端传入的公司或阶段 ID。
  const visible = trx
    .selectFrom("app.leads")
    .where("deleted_at", "is", null)
    .where(listViewFilter(auth, "leads") as never);
  const columns = await trx
    .selectFrom("app.options")
    .select("id")
    .where("set_key", "=", "leadStatus")
    .where("archived_at", "is", null)
    .orderBy("sort")
    .orderBy("id")
    .limit(MAX_COLUMNS + 1)
    .execute();
  if (columns.length > MAX_COLUMNS) return { mode: "fallback" };
  const ids = columns.map((r) => r.id);
  const status = sql<string | null>`CASE WHEN status_id = ANY(${ids}::uuid[]) THEN status_id END`;
  const countQuery = trx
    .selectFrom(visible.select(status.as("status")).as("allowed"))
    .select(["status", sql<string>`count(*)`.as("count"), sql<number>`grouping(status)`.as("total")])
    .groupBy(sql`GROUPING SETS ((), (status))`);
  const count = () => countQuery.execute();
  // RLS 按租户隔离；仅同一只读快照且本次确认全量可见的成员可共享纯计数。
  // 个人或受限范围、权限加载、卡片和姓名均重新查询。
  const counts = auth.tenantId && canReadAll(auth, "leads") ? await countCache.team(trx, auth.tenantId, countQuery.compile(), count) : await count();
  const rows = ids.length
    ? await trx
        .selectFrom("app.options as o")
        .innerJoinLateral(
          visible
            .select(["id", "name", "company", "owner_id as ownerId", "updated_at as updatedAt"])
            .where("app.leads.status_id", "=", sql.ref<string>("o.id"))
            .orderBy("updated_at", "desc")
            .orderBy("id", "desc")
            .limit(PAGE_SIZE)
            .as("card"),
          (join) => join.onTrue(),
        )
        .where("o.id", "in", ids)
        .select(["o.id as column", "card.id", "card.name", "card.company", "card.ownerId", "card.updatedAt"])
        .orderBy("card.updatedAt", "desc")
        .orderBy("card.id", "desc")
        .execute()
    : [];
  const ownerIds = [...new Set(rows.map((r) => r.ownerId))];
  const labels = ownerIds.length ? await trx.selectFrom("app.users").select(["id", "name"]).where("id", "in", ownerIds).execute() : [];
  const byColumn = new Map<string, z.infer<typeof card>[]>();
  for (const { column, updatedAt, ...row } of rows) {
    const cards = byColumn.get(column) ?? [];
    cards.push({ ...row, updatedAt: updatedAt.toISOString() });
    byColumn.set(column, cards);
  }
  const byStatus = new Map(counts.filter((r) => !r.total && r.status).map((r) => [r.status, Number(r.count)]));
  return {
    mode: "batch",
    pageSize: PAGE_SIZE,
    total: Number(counts.find((r) => r.total)?.count ?? 0),
    columns: ids.map((id) => ({ id, count: byStatus.get(id) ?? 0, cards: byColumn.get(id) ?? [] })),
    users: Object.fromEntries(labels.map((r) => [r.id, r.name])),
  };
}

const route = defineRoute({
  method: "get",
  path: "/v1/records/leads/board-initial",
  tags: ["记录：leads"],
  summary: "线索团队看板首屏：每列有界首批卡片、可见计数和负责人姓名；列过多时保持逐列分页",
  responses: { 200: json(result) },
});

export function registerLeadBoard(app: OpenAPIHono<AppEnv>, db: Deps["db"]): void {
  app.openapi(route, async (c) => {
    const auth = requireTenant(c);
    return c.json(await inTenant(db, auth, (trx) => readBoard(trx, auth), true), 200);
  });
}
