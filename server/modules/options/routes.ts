// 选项字典：读取、管理员改显示名及排序（S-13、S-16、S-23）。归档、合并和赢率另做。
import type { Selectable } from "kysely";
import { optionColors } from "../../../shared/option-color.ts";
import { localeCodes } from "../../../shared/locales.ts";
import type { DB } from "../../db/schema.ts";
import { audit, diff } from "../audit/audit.ts";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireAdmin, requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, z } from "../../http/openapi.ts";
import { inTenant, type Trx } from "../../db/tx.ts";
import { moveOption } from "./order.ts";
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
    colorOverride: z.enum(optionColors).optional(),
    sort: z.number(),
    builtin: z.boolean(),
    kind: z.string(),
    probability: z.number().nullable(),
    archived: z.boolean(),
  })
  .openapi("Option");

const COLS = ["id", "set_key", "key", "label", "labels", "color", "color_override", "sort", "builtin", "kind", "probability", "archived_at"] as const;
type OptionRow = Pick<Selectable<DB["app.options"]>, (typeof COLS)[number]>;

async function lockOption(trx: Trx, tenantId: string, id: string) {
  const option = await trx.selectFrom("app.options").select(COLS).where("tenant_id", "=", tenantId).where("id", "=", id).forUpdate().executeTakeFirst();
  if (!option) throw new AppError("NOT_FOUND");
  return option;
}

const toOption = (r: OptionRow): z.infer<typeof Option> => ({
  id: r.id,
  set: r.set_key as (typeof sets)[number],
  key: r.key,
  label: r.label,
  labels: r.labels,
  color: r.color,
  ...(r.color_override !== null && { colorOverride: r.color_override }),
  sort: r.sort,
  builtin: r.builtin,
  kind: r.kind,
  probability: r.probability === null ? null : Number(r.probability),
  archived: Boolean(r.archived_at),
});

const list = defineRoute({
  method: "get",
  path: "/v1/options",
  tags: ["业务配置"],
  summary: "选项字典（可按选项集筛）",
  request: { query: z.object({ set: z.enum(sets).optional() }) },
  responses: { 200: json(z.object({ data: z.array(Option) })) },
});

const management = defineRoute({
  method: "get",
  path: "/v1/options/manage",
  tags: ["业务配置"],
  summary: "管理员按选项集分页读取配置，包含已归档和内置项",
  request: {
    query: z.object({
      set: z.enum(sets),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }),
  },
  responses: {
    200: json(
      z.object({
        data: z.array(Option),
        meta: z.object({ page: z.number(), pageSize: z.number(), hasMore: z.boolean() }),
      }),
    ),
  },
});
const displayName = z.string().trim().min(1).max(80);
const rename = defineRoute({
  method: "patch",
  path: "/v1/options/{id}/labels",
  tags: ["业务配置"],
  summary: "管理员修改字典选项的默认或指定语言显示名，不改选项含义",
  request: {
    params: z.object({ id: z.uuid() }),
    ...body(
      z
        .strictObject({
          label: displayName.nullable().optional().describe("null 恢复默认词条"),
          labels: z.partialRecord(z.enum(localeCodes), displayName.nullable()).optional().describe("只更新指定语言，null 清除该语言覆盖"),
        })
        .refine((input) => input.label !== undefined || Boolean(Object.keys(input.labels ?? {}).length), "请至少修改一个显示名"),
    ),
  },
  responses: { 200: json(z.object({ data: Option })) },
});

const reorder = defineRoute({
  method: "patch",
  path: "/v1/options/{id}/order",
  tags: ["业务配置"],
  summary: "管理员把选项移到同组某个选项之前或之后，仅改变顺序",
  request: {
    params: z.object({ id: z.uuid() }),
    ...body(z.strictObject({ set: z.enum(sets), anchorId: z.uuid(), placement: z.enum(["before", "after"]) })),
  },
  responses: { 200: json(z.object({ changed: z.boolean() })) },
});

const recolor = defineRoute({
  method: "patch",
  path: "/v1/options/{id}/color",
  tags: ["业务配置"],
  summary: "管理员为可配置选项指定主题颜色，null 恢复默认色",
  request: {
    params: z.object({ id: z.uuid() }),
    ...body(z.strictObject({ color: z.enum(optionColors).nullable() })),
  },
  responses: { 200: json(z.object({ data: Option })) },
});

export function optionRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { set } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) => {
      let q = trx.selectFrom("app.options").select(COLS);
      if (set) q = q.where("set_key", "=", set);
      return q.orderBy("set_key").orderBy("sort").orderBy("id").execute();
    });
    return c.json({ data: rows.map(toOption) }, 200);
  });

  app.openapi(management, async (c) => {
    const auth = requireAdmin(c);
    const { set, page, pageSize } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) =>
      trx
        .selectFrom("app.options")
        .select(COLS)
        .where("tenant_id", "=", auth.tenantId)
        .where("set_key", "=", set)
        .orderBy("sort")
        .orderBy("id")
        .limit(pageSize + 1)
        .offset((page - 1) * pageSize)
        .execute(),
    );
    return c.json({ data: rows.slice(0, pageSize).map(toOption), meta: { page, pageSize, hasMore: rows.length > pageSize } }, 200);
  });

  app.openapi(reorder, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const move = c.req.valid("json");
    const changed = await inTenant(db, auth, (trx) => moveOption(trx, auth, id, move, c.var.requestId));
    return c.json({ changed }, 200);
  });

  app.openapi(recolor, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const { color } = c.req.valid("json");
    const option = await inTenant(db, auth, async (trx) => {
      const locked = await lockOption(trx, auth.tenantId, id);
      if (locked.builtin || locked.key === "other") throw new AppError("FORBIDDEN");
      if (locked.color_override === color) return locked;
      const updated = await trx
        .updateTable("app.options")
        .set({ color_override: color })
        .where("id", "=", id)
        .where("tenant_id", "=", auth.tenantId)
        .returning(COLS)
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        auth,
        { action: "option.recolor", object: "options", recordId: id, changes: { colorOverride: [locked.color_override, color] } },
        c.var.requestId,
      );
      return updated;
    });
    return c.json({ data: toOption(option) }, 200);
  });

  app.openapi(rename, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const current = await inTenant(db, auth, async (trx) => {
      const locked = await lockOption(trx, auth.tenantId, id);
      const label = input.label === undefined ? locked.label : (input.label ?? "");
      const labels = { ...locked.labels };
      for (const [locale, name] of Object.entries(input.labels ?? {})) {
        if (name === null) delete labels[locale];
        else labels[locale] = name;
      }
      const changes = diff({ label: locked.label, labels: locked.labels }, { label, labels });
      if (!Object.keys(changes).length) return locked;
      const updated = await trx
        .updateTable("app.options")
        .set({ label, labels: JSON.stringify(labels) })
        .where("id", "=", id)
        .where("tenant_id", "=", auth.tenantId)
        .returning(COLS)
        .executeTakeFirstOrThrow();
      await audit(trx, auth, { action: "option.rename", object: "options", recordId: id, changes }, c.var.requestId);
      return updated;
    });
    return c.json({ data: toOption(current) }, 200);
  });
}
