// 选项字典读取（状态、阶段、原因、联系人角色、赢率）。增删改排序、合并、归档在 M1（S-12 起）。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";

const sets = ["leadStatus", "companyStatus", "stage", "invalidReason", "churnReason", "lostReason", "pauseReason", "contactRole"] as const;
export const Option = z
  .object({
    id: z.string(),
    set: z.enum(sets),
    key: z.string(),
    label: z.string(),
    labels: z.record(z.string(), z.string()),
    color: z.string(),
    sort: z.number(),
    builtin: z.boolean(),
    kind: z.string(),
    probability: z.number().nullable(),
    archived: z.boolean(),
  })
  .openapi("Option");

const list = defineRoute({
  method: "get",
  path: "/v1/options",
  tags: ["业务配置"],
  summary: "选项字典（可按选项集筛）",
  request: { query: z.object({ set: z.enum(sets).optional() }) },
  responses: { 200: json(z.object({ data: z.array(Option) })) },
});

export function optionRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { set } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) => {
      let q = trx
        .selectFrom("app.options")
        .select(["id", "set_key", "key", "label", "labels", "color", "sort", "builtin", "kind", "probability", "archived_at"]);
      if (set) q = q.where("set_key", "=", set);
      return q.orderBy("set_key").orderBy("sort").execute();
    });
    return c.json(
      {
        data: rows.map((r) => ({
          id: r.id,
          set: r.set_key as (typeof sets)[number],
          key: r.key,
          label: r.label,
          labels: r.labels,
          color: r.color,
          sort: r.sort,
          builtin: r.builtin,
          kind: r.kind,
          probability: r.probability === null ? null : Number(r.probability),
          archived: Boolean(r.archived_at),
        })),
      },
      200,
    );
  });
}
