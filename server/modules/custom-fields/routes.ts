// 自定义字段定义的后端（CF-01/02/06/09/10）：新建、改名 / 说明 / 必填 / 默认值 / 选项、停用与启用、彻底删除（须先停用，写审计，值一并清掉）。
// 界面在 M1B；M0 先交付接口和数据层。
import { randomBytes } from "node:crypto";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { objectKeys } from "../../../shared/permissions.ts";
import { objects } from "../../../shared/objects.ts";
import { requireAdmin, requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { loose } from "../records/repo.ts";
import { validateCustomDefault } from "./values.ts";

export const FIELD_LIMIT = 50;
const tags = ["自定义字段"];
const types = ["text", "longText", "number", "currency", "date", "datetime", "boolean", "select", "multiSelect", "link", "rating", "address"] as const;
const Choice = z.object({
  key: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  label: z.string().min(1).max(80),
  color: z.string().max(20).optional(),
  archived: z.boolean().optional(),
});
const Config = z.object({ options: z.array(Choice).max(200).optional() }).catchall(z.unknown());
function assertDistinctChoices(config: z.infer<typeof Config>): void {
  const options = config.options ?? [];
  if (new Set(options.map((item) => item.key)).size !== options.length)
    throw new AppError("VALIDATION_FAILED", {}, [{ path: "config.options", message: "选项编号不能重复" }]);
}

const FieldDef = z
  .object({
    id: z.string(),
    object: z.enum(objectKeys),
    key: z.string(),
    name: z.string(),
    description: z.string(),
    type: z.enum(types),
    required: z.boolean(),
    defaultValue: z.unknown().nullable(),
    config: Config,
    uniqueValue: z.boolean(),
    sort: z.number(),
    disabled: z.boolean(),
  })
  .openapi("CustomFieldDef");
const IdParam = z.object({ id: z.uuid() });

const list = defineRoute({
  method: "get",
  path: "/v1/custom-fields",
  tags,
  summary: "某类记录的自定义字段（含已停用）",
  request: { query: z.object({ object: z.enum(objectKeys) }) },
  responses: { 200: json(z.object({ data: z.array(FieldDef) })) },
});
const create = defineRoute({
  method: "post",
  path: "/v1/custom-fields",
  tags,
  summary: "新建自定义字段（每类记录最多 50 个）",
  request: body(
    z.object({
      object: z.enum(objectKeys),
      name: z.string().trim().min(1).max(80),
      description: z.string().max(500).default(""),
      type: z.enum(types),
      required: z.boolean().default(false),
      defaultValue: z.unknown().optional(),
      config: Config.default({}),
      uniqueValue: z.boolean().default(false),
    }),
  ),
  responses: { 201: json(z.object({ data: FieldDef })) },
});
const update = defineRoute({
  method: "patch",
  path: "/v1/custom-fields/{id}",
  tags,
  summary: "修改名称、说明、必填、默认值、选项；停用 / 启用（类型不能改）",
  request: {
    params: IdParam,
    ...body(
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        description: z.string().max(500).optional(),
        required: z.boolean().optional(),
        defaultValue: z.unknown().optional(),
        config: Config.optional(),
        disabled: z.boolean().optional(),
        sort: z.number().int().optional(),
      }),
    ),
  },
  responses: { 200: json(z.object({ data: FieldDef })) },
});
const purge = defineRoute({
  method: "delete",
  path: "/v1/custom-fields/{id}",
  tags,
  summary: "彻底删除已停用的字段（数据不可恢复）",
  request: { params: IdParam },
  responses: { 200: json(Ok) },
});

type Row = {
  id: string;
  object: string;
  key: string;
  name: string;
  description: string;
  type: string;
  required: boolean;
  default_value: unknown;
  config: Record<string, unknown>;
  unique_value: boolean;
  sort: number;
  disabled_at: Date | null;
};
const shape = (r: Row) => ({
  id: r.id,
  object: r.object as (typeof objectKeys)[number],
  key: r.key,
  name: r.name,
  description: r.description,
  type: r.type as (typeof types)[number],
  required: r.required,
  defaultValue: r.default_value ?? null,
  config: r.config,
  uniqueValue: r.unique_value,
  sort: r.sort,
  disabled: Boolean(r.disabled_at),
});
const cols = ["id", "object", "key", "name", "description", "type", "required", "default_value", "config", "unique_value", "sort", "disabled_at"] as const;

export function customFieldRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { object } = c.req.valid("query");
    const rows = await inTenant(db, auth, (trx) =>
      trx.selectFrom("app.custom_field_defs").select(cols).where("object", "=", object).orderBy("sort").orderBy("created_at").execute(),
    );
    return c.json({ data: rows.map(shape) }, 200);
  });

  app.openapi(create, async (c) => {
    const auth = requireAdmin(c);
    const v = c.req.valid("json");
    assertDistinctChoices(v.config);
    const defaultValue = validateCustomDefault(v, v.defaultValue);
    const row = await inTenant(db, auth, async (trx) => {
      // 同一家公司同一对象并发新建时串行，保证上限不被突破（事务级咨询锁，多实例也有效）
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`cf:${auth.tenantId}:${v.object}`}))`.execute(trx);
      const n = (
        await trx
          .selectFrom("app.custom_field_defs")
          .select(sql<number>`count(*)::int`.as("n"))
          .where("object", "=", v.object)
          .executeTakeFirstOrThrow()
      ).n;
      if (n >= FIELD_LIMIT) throw new AppError("FIELD_LIMIT_REACHED", { limit: String(FIELD_LIMIT) });
      const r = await trx
        .insertInto("app.custom_field_defs")
        .values({
          tenant_id: auth.tenantId,
          object: v.object,
          key: `cf_${randomBytes(5).toString("hex")}`,
          name: v.name,
          description: v.description,
          type: v.type,
          required: v.required,
          default_value: defaultValue === null ? null : JSON.stringify(defaultValue),
          config: JSON.stringify(v.config),
          unique_value: v.uniqueValue,
          sort: n,
          created_by: auth.userId,
        })
        .returning(cols)
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        auth,
        { action: "customField.create", object: "custom_fields", recordId: r.id, changes: { object: v.object, name: v.name, type: v.type } },
        c.var.requestId,
      );
      return r;
    });
    return c.json({ data: shape(row as Row) }, 201);
  });

  app.openapi(update, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const v = c.req.valid("json");
    const row = await inTenant(db, auth, async (trx) => {
      if (Object.keys(v).length === 0) {
        const existing = await trx.selectFrom("app.custom_field_defs").select(cols).where("id", "=", id).executeTakeFirst();
        if (!existing) throw new AppError("NOT_FOUND");
        return existing;
      }
      let defaultValue: unknown;
      if (v.config !== undefined || v.defaultValue !== undefined) {
        const current = await trx
          .selectFrom("app.custom_field_defs")
          .select(["type", "config", "default_value"])
          .where("id", "=", id)
          .forUpdate()
          .executeTakeFirst();
        if (!current) throw new AppError("NOT_FOUND");
        if (v.config !== undefined) assertDistinctChoices(v.config);
        defaultValue = validateCustomDefault(
          { type: current.type, config: v.config ?? current.config },
          v.defaultValue === undefined ? current.default_value : v.defaultValue,
        );
      }
      const r = await trx
        .updateTable("app.custom_field_defs")
        .set({
          ...(v.name && { name: v.name }),
          ...(v.description !== undefined && { description: v.description }),
          ...(v.required !== undefined && { required: v.required }),
          ...(v.sort !== undefined && { sort: v.sort }),
          ...(defaultValue !== undefined && { default_value: defaultValue === null ? null : JSON.stringify(defaultValue) }),
          ...(v.config && { config: JSON.stringify(v.config) }),
          ...(v.disabled !== undefined && { disabled_at: v.disabled ? new Date() : null }),
        })
        .where("id", "=", id)
        .returning(cols)
        .executeTakeFirst();
      if (!r) throw new AppError("NOT_FOUND");
      await audit(
        trx,
        auth,
        {
          action: v.disabled !== undefined ? (v.disabled ? "customField.disable" : "customField.enable") : "customField.update",
          object: "custom_fields",
          recordId: id,
          changes: v,
        },
        c.var.requestId,
      );
      return r;
    });
    return c.json({ data: shape(row as Row) }, 200);
  });

  app.openapi(purge, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      const def = await trx.selectFrom("app.custom_field_defs").select(["object", "key", "name", "disabled_at"]).where("id", "=", id).executeTakeFirst();
      if (!def) throw new AppError("NOT_FOUND");
      if (!def.disabled_at) throw new AppError("FIELD_NOT_DISABLED");
      await loose(trx)
        .updateTable(objects[def.object as (typeof objectKeys)[number]].table)
        .set({ custom: sql`custom - ${def.key}` })
        .where(sql<boolean>`custom ? ${def.key}`)
        .execute();
      await trx.deleteFrom("app.custom_field_defs").where("id", "=", id).execute();
      await audit(
        trx,
        auth,
        { action: "customField.purge", object: "custom_fields", recordId: id, changes: { name: def.name, key: def.key } },
        c.var.requestId,
      );
    });
    return c.json({ ok: true as const }, 200);
  });
}
