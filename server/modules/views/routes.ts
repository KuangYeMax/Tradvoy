// 保存视图（VW-01、VW-02、VW-10）：列表 / 看板顶部的视图页签。行级安全决定谁看得到（公司全员 / 仅自己）、谁能改（创建人）。
// 视图只存字段键和选项编号；看的人仍按自己的权限看数据。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";

const tags = ["视图"];
const objects = ["leads", "companies", "contacts", "opportunities", "tasks"] as const;
const key = z.string().max(40);

export const ViewState = z
  .object({
    mode: z.enum(["list", "kanban"]).default("list"),
    scope: z.enum(["team", "mine"]).optional(),
    q: z.string().max(100).optional(),
    filter: z.record(key, z.array(z.string().max(100)).max(50)).optional(),
    sort: key.optional(),
    group: key.optional(),
    cols: z.array(key).max(60).optional(),
  })
  .openapi("ViewState");
export const SavedView = z
  .object({
    id: z.string(),
    object: z.enum(objects),
    name: z.string(),
    icon: z.string(),
    visibility: z.enum(["private", "company"]),
    state: ViewState,
    sort: z.number(),
    mine: z.boolean().describe("是不是我建的（只有创建人能改、删）"),
    createdAt: z.string(),
  })
  .openapi("SavedView");
const ViewInput = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z.string().max(40).optional(),
  visibility: z.enum(["private", "company"]),
  state: ViewState,
});
// 只有新建才默认仅自己可见；PATCH 的省略字段不覆盖已保存的值。
const CreateInput = ViewInput.extend({ visibility: ViewInput.shape.visibility.default("private"), object: z.enum(objects) });
const IdParam = z.object({ id: z.uuid() });

type Row = {
  id: string;
  object: string;
  name: string;
  icon: string;
  visibility: string;
  state: unknown;
  sort: number;
  created_by: string;
  created_at: Date | string;
};
const toApi = (r: Row, userId: string): z.infer<typeof SavedView> => ({
  id: r.id,
  object: r.object as (typeof objects)[number],
  name: r.name,
  icon: r.icon,
  visibility: r.visibility as "private" | "company",
  state: ViewState.parse(r.state ?? {}),
  sort: r.sort,
  mine: r.created_by === userId,
  createdAt: new Date(r.created_at).toISOString(),
});
const COLS = ["id", "object", "name", "icon", "visibility", "state", "sort", "created_by", "created_at"] as const;

const list = defineRoute({
  method: "get",
  path: "/v1/views",
  tags,
  summary: "某类记录的保存视图（公司全员的 + 我自己的），按排序",
  request: { query: z.object({ object: z.enum(objects) }) },
  responses: { 200: json(z.object({ data: z.array(SavedView) })) },
});
const create = defineRoute({
  method: "post",
  path: "/v1/views",
  tags,
  summary: "保存为新视图（放在最后）",
  request: body(CreateInput),
  responses: { 201: json(z.object({ data: SavedView })) },
});
const update = defineRoute({
  method: "patch",
  path: "/v1/views/{id}",
  tags,
  summary: "保存改动 / 改名 / 换图标 / 改可见范围（只有创建人）",
  request: { params: IdParam, ...body(ViewInput.partial()) },
  responses: { 200: json(z.object({ data: SavedView })) },
});
const remove = defineRoute({
  method: "delete",
  path: "/v1/views/{id}",
  tags,
  summary: "删除视图（只有创建人）",
  request: { params: IdParam },
  responses: { 200: json(Ok) },
});
const reorder = defineRoute({
  method: "post",
  path: "/v1/views/reorder",
  tags,
  summary: "拖动排序：按给定顺序重排我建的视图（别人的视图忽略）",
  request: body(z.object({ ids: z.array(z.uuid()).min(1).max(100) })),
  responses: { 200: json(Ok) },
});

export function viewRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { object } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) =>
      trx.selectFrom("app.saved_views").select(COLS).where("object", "=", object).orderBy("sort").orderBy("created_at").execute(),
    );
    return c.json({ data: rows.map((r) => toApi(r as Row, auth.userId)) }, 200);
  });
  app.openapi(create, async (c) => {
    const auth = requireTenant(c);
    const v = c.req.valid("json");
    const row = await inTenant(db, auth, async (trx) => {
      const next = await trx
        .selectFrom("app.saved_views")
        .select(sql<number>`coalesce(max(sort), 0) + 1`.as("n"))
        .where("object", "=", v.object)
        .executeTakeFirstOrThrow();
      return trx
        .insertInto("app.saved_views")
        .values({
          tenant_id: auth.tenantId,
          object: v.object,
          name: v.name,
          icon: v.icon ?? "bookmark",
          visibility: v.visibility,
          state: JSON.stringify(v.state),
          sort: next.n,
          created_by: auth.userId,
        })
        .returning(COLS)
        .executeTakeFirstOrThrow();
    });
    return c.json({ data: toApi(row as Row, auth.userId) }, 201);
  });
  app.openapi(update, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const v = c.req.valid("json");
    const row = await inTenant(db, auth, (trx) =>
      trx
        .updateTable("app.saved_views")
        .set({
          ...(v.name !== undefined && { name: v.name }),
          ...(v.icon !== undefined && { icon: v.icon }),
          ...(v.visibility !== undefined && { visibility: v.visibility }),
          ...(v.state !== undefined && { state: JSON.stringify(v.state) }),
          updated_at: new Date(),
        })
        .where("id", "=", id)
        .where("created_by", "=", auth.userId)
        .returning(COLS)
        .executeTakeFirst(),
    );
    if (!row) throw new AppError("NOT_FOUND");
    return c.json({ data: toApi(row as Row, auth.userId) }, 200);
  });
  app.openapi(remove, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const r = await inTenant(db, auth, (trx) =>
      trx.deleteFrom("app.saved_views").where("id", "=", id).where("created_by", "=", auth.userId).executeTakeFirst(),
    );
    if (!Number(r.numDeletedRows)) throw new AppError("NOT_FOUND");
    return c.json({ ok: true as const }, 200);
  });
  app.openapi(reorder, async (c) => {
    const auth = requireTenant(c);
    const { ids } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      for (const [i, id] of ids.entries())
        await trx
          .updateTable("app.saved_views")
          .set({ sort: i + 1 })
          .where("id", "=", id)
          .where("created_by", "=", auth.userId)
          .execute();
    });
    return c.json({ ok: true as const }, 200);
  });
}
