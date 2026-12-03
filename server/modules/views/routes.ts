// 保存视图（VW-01、VW-02、VW-10）：列表 / 看板顶部的视图页签。行级安全决定谁看得到（公司全员 / 仅自己）、谁能改（创建人）。
// 视图只存字段键和选项编号；看的人仍按自己的权限看数据。
import { createHash } from "node:crypto";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { inTenant, type Trx } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";
import { lockOwnViews, reorderOwnViews } from "./order.ts";
import { viewFilter } from "../records/scope.ts";
import { projectViewState, ViewState, viewObjects } from "./state.ts";

const tags = ["视图"];
export const SavedView = z
  .object({
    id: z.string(),
    object: z.enum(viewObjects),
    name: z.string(),
    icon: z.string(),
    visibility: z.enum(["private", "company"]),
    state: ViewState,
    configurationRestricted: z.boolean().describe("部分原配置不可用；不要当作原配置自动应用"),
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
// 只有新建才默认仅自己可见；PATCH 省略的字段原样保留。
const CreateInput = ViewInput.extend({ visibility: ViewInput.shape.visibility.default("private"), object: z.enum(viewObjects) });
const IdParam = z.object({ id: z.uuid() });
const ObjectQuery = z.object({ object: z.enum(viewObjects) });
const StateVersion = z.string().regex(/^[a-f0-9]{64}$/);
const ViewDetail = z.object({ data: SavedView, stateVersion: StateVersion.optional().describe("有权覆盖原配置的创建人才能取得；只标识视图配置") });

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
  object: r.object as (typeof viewObjects)[number],
  name: r.name,
  icon: r.icon,
  visibility: r.visibility as "private" | "company",
  ...projectViewState(r.object as (typeof viewObjects)[number], ViewState.parse(r.state ?? {}), r.created_by === userId),
  sort: r.sort,
  mine: r.created_by === userId,
  createdAt: new Date(r.created_at).toISOString(),
});
const stateVersion = (state: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(state ?? {}))
    .digest("hex");

const toDetail = (row: Row, userId: string) => {
  const data = toApi(row, userId);
  return { data, ...(data.mine && !data.configurationRestricted ? { stateVersion: stateVersion(row.state) } : {}) };
};

const lockOwnedView = (trx: Trx, id: string, userId: string) =>
  trx.selectFrom("app.saved_views").where("id", "=", id).where("created_by", "=", userId).forUpdate();

async function ownedViewObject(trx: Trx, id: string, userId: string) {
  const row = await lockOwnedView(trx, id, userId).select("object").executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return z.enum(viewObjects).parse(row.object);
}

const COLS = ["id", "object", "name", "icon", "visibility", "state", "sort", "created_by", "created_at"] as const;

const list = defineRoute({
  method: "get",
  path: "/v1/views",
  tags,
  summary: "按页读取当前账号可见的保存视图",
  request: {
    query: z.object({
      object: z.enum(viewObjects),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }),
  },
  responses: { 200: json(z.object({ data: z.array(SavedView), meta: z.object({ page: z.number(), pageSize: z.number(), hasMore: z.boolean() }) })) },
});
const get = defineRoute({
  method: "get",
  path: "/v1/views/{id}",
  tags,
  summary: "按编号读取一个当前账号可见的保存视图",
  request: { params: IdParam, query: ObjectQuery },
  responses: { 200: json(ViewDetail) },
});
const replaceState = defineRoute({
  method: "put",
  path: "/v1/views/{id}/state",
  tags,
  summary: "创建人按已读取的配置版本覆盖视图，仅更新配置",
  request: { params: IdParam, query: ObjectQuery, ...body(z.strictObject({ expectedStateVersion: StateVersion, state: ViewState })) },
  responses: { 200: json(ViewDetail) },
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
  request: body(z.object({ object: z.enum(viewObjects), ids: z.array(z.uuid()).min(1).max(100) })),
  responses: { 200: json(Ok) },
});

export function viewRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { object, page, pageSize } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) => {
      viewFilter(auth, object);
      return trx
        .selectFrom("app.saved_views")
        .select(COLS)
        .where("object", "=", object)
        .orderBy("sort")
        .orderBy("created_at")
        .orderBy("id")
        .limit(pageSize + 1)
        .offset((page - 1) * pageSize)
        .execute();
    });
    return c.json({ data: rows.slice(0, pageSize).map((r) => toApi(r as Row, auth.userId)), meta: { page, pageSize, hasMore: rows.length > pageSize } }, 200);
  });
  app.openapi(get, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { object } = c.req.valid("query");
    c.header("Cache-Control", "private, no-store");
    const row = await inTenant(db, auth, (trx) => {
      viewFilter(auth, object);
      return trx.selectFrom("app.saved_views").select(COLS).where("id", "=", id).where("object", "=", object).executeTakeFirst();
    });
    if (!row) throw new AppError("NOT_FOUND");
    return c.json(toDetail(row as Row, auth.userId), 200);
  });
  app.openapi(replaceState, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { object } = c.req.valid("query");
    const next = c.req.valid("json");
    c.header("Cache-Control", "private, no-store");
    const saved = await inTenant(db, auth, async (trx) => {
      viewFilter(auth, object);
      // The existing PATCH/DELETE handlers also lock this row, so the version check and write cannot interleave.
      const current = await lockOwnedView(trx, id, auth.userId).where("object", "=", object).select(COLS).executeTakeFirst();
      if (!current) throw new AppError("NOT_FOUND");
      const detail = toDetail(current as Row, auth.userId);
      if (!detail.stateVersion) throw new AppError("FORBIDDEN");
      if (next.expectedStateVersion !== detail.stateVersion) throw new AppError("SAVED_VIEW_STATE_CONFLICT");
      if (projectViewState(object, next.state, true).configurationRestricted) throw new AppError("SAVED_VIEW_STATE_RESTRICTED");
      return trx
        .updateTable("app.saved_views")
        .set({ state: JSON.stringify(next.state), updated_at: new Date() })
        .where("id", "=", id)
        .where("object", "=", object)
        .where("created_by", "=", auth.userId)
        .returning(COLS)
        .executeTakeFirstOrThrow();
    });
    return c.json(toDetail(saved as Row, auth.userId), 200);
  });
  app.openapi(create, async (c) => {
    const auth = requireTenant(c);
    const v = c.req.valid("json");
    const row = await inTenant(db, auth, async (trx) => {
      viewFilter(auth, v.object);
      await lockOwnViews(trx, auth.tenantId, auth.userId, v.object);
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
    const row = await inTenant(db, auth, async (trx) => {
      viewFilter(auth, await ownedViewObject(trx, id, auth.userId));
      return trx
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
        .executeTakeFirst();
    });
    if (!row) throw new AppError("NOT_FOUND");
    return c.json({ data: toApi(row as Row, auth.userId) }, 200);
  });
  app.openapi(remove, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const r = await inTenant(db, auth, async (trx) => {
      viewFilter(auth, await ownedViewObject(trx, id, auth.userId));
      return trx.deleteFrom("app.saved_views").where("id", "=", id).where("created_by", "=", auth.userId).executeTakeFirst();
    });
    if (!Number(r.numDeletedRows)) throw new AppError("NOT_FOUND");
    return c.json({ ok: true as const }, 200);
  });
  app.openapi(reorder, async (c) => {
    const auth = requireTenant(c);
    const { object, ids } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      viewFilter(auth, object);
      await lockOwnViews(trx, auth.tenantId, auth.userId, object);
      await reorderOwnViews(trx, auth.tenantId, auth.userId, object, [...new Set(ids)]);
    });
    return c.json({ ok: true as const }, 200);
  });
}
