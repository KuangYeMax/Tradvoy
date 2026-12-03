// 角色与权限（P-05–P-09、P-11）：三个内置角色 + 自定义角色；每类记录的查看 / 新建 / 编辑 / 删除及范围；四项销售能力；页面访问。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { effective, ruleKinds, summarizeEffective, type RuleOp } from "../../../shared/data-rules.ts";
import { capabilities, objectKeys, objectPermission, hasCapability, type RolePermissions } from "../../../shared/permissions.ts";
import { requireAdmin } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { inTenant, loadRules } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";

const tags = ["用户与角色"];
const ObjectPerm = z.object({
  view: z.enum(["all", "own", "none"]),
  create: z.boolean(),
  edit: z.enum(["all", "own", "none"]),
  delete: z.enum(["all", "own", "created", "none"]),
});
export const PermissionsSchema = z
  .object({
    admin: z.boolean().optional(),
    pages: z.array(z.string().max(60)).max(100).optional(),
    objects: z.partialRecord(z.enum(objectKeys), ObjectPerm).optional(),
    capabilities: z.array(z.enum(capabilities)).optional(),
  })
  .openapi("RolePermissions");
export const Role = z
  .object({
    id: z.string(),
    key: z.string(),
    name: z.string(),
    builtin: z.boolean(),
    permissions: PermissionsSchema,
    memberCount: z.number(),
  })
  .openapi("Role");
const IdParam = z.object({ id: z.uuid() });

const list = defineRoute({
  method: "get",
  path: "/v1/roles",
  tags,
  summary: "角色列表（按页）",
  request: { query: Paging.extend({ page: z.coerce.number().int().min(1).max(1_000_000).default(1) }) },
  responses: { 200: json(pageOf(Role, "RolePage")) },
});
const create = defineRoute({
  method: "post",
  path: "/v1/roles",
  tags,
  summary: "新建角色：名称 + 标识（P-06）",
  request: body(z.object({ key: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), name: z.string().trim().min(1).max(60), permissions: PermissionsSchema })),
  responses: { 201: json(z.object({ id: z.string() })) },
});
const update = defineRoute({
  method: "patch",
  path: "/v1/roles/{id}",
  tags,
  summary: "改角色名称和权限（管理员角色的权限不能改）",
  request: { params: IdParam, ...body(z.object({ name: z.string().trim().min(1).max(60).optional(), permissions: PermissionsSchema.optional() })) },
  responses: { 200: json(Ok) },
});
const remove = defineRoute({
  method: "delete",
  path: "/v1/roles/{id}",
  tags,
  summary: "删除自定义角色（还有成员在用时不能删）",
  request: { params: IdParam },
  responses: { 200: json(Ok) },
});
const check = defineRoute({
  method: "get",
  path: "/v1/roles/check",
  tags,
  summary: "权限检查：成员或有效 API 密钥对某类记录的操作和规则来源（P-11）",
  request: {
    query: z
      .object({
        userId: z.uuid().optional().describe("在职成员 ID，与 apiKeyId 二选一"),
        apiKeyId: z.uuid().optional().describe("API 密钥记录 ID（不是密钥本身），与 userId 二选一"),
        object: z.enum(objectKeys),
        action: z.enum(["view", "create", "edit", "delete", ...capabilities]),
      })
      .refine((v) => Boolean(v.userId) !== Boolean(v.apiKeyId), { path: ["userId"], message: "请提供成员 ID 或 API 密钥记录 ID，二选一" }),
  },
  responses: {
    200: json(
      z
        .object({
          result: z.enum(["allow", "scoped", "deny"]),
          scope: z.string().nullable(),
          roleKey: z.string(),
          roleName: z.string(),
          rules: z.array(z.object({ key: z.string(), name: z.string(), kind: z.enum(ruleKinds) })).describe("参与判定的数据规则（P-10）"),
        })
        .openapi("PermissionCheck"),
    ),
  },
});

export function roleRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireAdmin(c);
    const { page, pageSize } = c.req.valid("query");
    const result = await inTenant(db, auth, async (trx) => {
      const rows = await trx
        .with("role_page", (q) =>
          q
            .selectFrom("app.roles")
            .select(["id", "key", "name", "builtin", "permissions", "created_at"])
            .where("tenant_id", "=", auth.tenantId)
            .orderBy("builtin", "desc")
            .orderBy("created_at")
            .orderBy("id")
            .offset((page - 1) * pageSize)
            .limit(pageSize),
        )
        .with("member_counts", (q) =>
          q
            .selectFrom("app.memberships as m")
            .innerJoin("role_page as r", "r.id", "m.role_id")
            .where("m.tenant_id", "=", auth.tenantId)
            .select(["m.role_id", sql<number>`count(*)::int`.as("n")])
            .groupBy("m.role_id"),
        )
        .selectFrom("role_page as r")
        .leftJoin("member_counts as m", "m.role_id", "r.id")
        .select(["r.id", "r.key", "r.name", "r.builtin", "r.permissions", "m.n as memberCount"])
        .orderBy("r.builtin", "desc")
        .orderBy("r.created_at")
        .orderBy("r.id")
        .execute();
      const { total } = await trx
        .selectFrom("app.roles")
        .where("tenant_id", "=", auth.tenantId)
        .select(sql<string>`count(*)`.as("total"))
        .executeTakeFirstOrThrow();
      return {
        data: rows.map((r) => ({ ...r, permissions: r.permissions as RolePermissions, memberCount: r.memberCount ?? 0 })),
        meta: { page, pageSize, total: Number(total) },
      };
    });
    return c.json(result, 200);
  });

  app.openapi(create, async (c) => {
    const auth = requireAdmin(c);
    const v = c.req.valid("json");
    const id = await inTenant(db, auth, async (trx) => {
      const r = await trx
        .insertInto("app.roles")
        .values({ tenant_id: auth.tenantId, key: v.key, name: v.name, permissions: JSON.stringify({ ...v.permissions, admin: false }) })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, auth, { action: "role.create", object: "roles", recordId: r.id, changes: v }, c.var.requestId);
      return r.id;
    });
    return c.json({ id }, 201);
  });

  app.openapi(update, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const v = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      const role = await trx.selectFrom("app.roles").select(["key", "permissions"]).where("id", "=", id).executeTakeFirst();
      if (!role) throw new AppError("NOT_FOUND");
      if (role.key === "admin" && v.permissions) throw new AppError("BUILTIN_PROTECTED");
      if (Object.keys(v).length === 0) return;
      await trx
        .updateTable("app.roles")
        .set({
          ...(v.name ? { name: v.name } : {}),
          ...(v.permissions ? { permissions: JSON.stringify({ ...v.permissions, admin: false }) } : {}),
        })
        .where("id", "=", id)
        .execute();
      await audit(trx, auth, { action: "role.update", object: "roles", recordId: id, changes: { before: role.permissions, after: v } }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(remove, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      const role = await trx.selectFrom("app.roles").select("builtin").where("id", "=", id).executeTakeFirst();
      if (!role) throw new AppError("NOT_FOUND");
      if (role.builtin) throw new AppError("BUILTIN_PROTECTED");
      await trx.deleteFrom("app.roles").where("id", "=", id).execute();
      await audit(trx, auth, { action: "role.delete", object: "roles", recordId: id }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(check, async (c) => {
    const auth = requireAdmin(c);
    const { userId, apiKeyId, object, action } = c.req.valid("query");
    const { role, rules } = await inTenant(db, auth, async (trx) => {
      const key = apiKeyId
        ? await trx
            .selectFrom("app.api_keys")
            .select("user_id")
            .where("id", "=", apiKeyId)
            .where("revoked_at", "is", null)
            .where((eb) => eb.or([eb("expires_at", "is", null), eb("expires_at", ">", new Date())]))
            .executeTakeFirst()
        : undefined;
      const subjectId = apiKeyId ? key?.user_id : userId;
      if (!subjectId) throw new AppError("NOT_FOUND");
      const found = await trx
        .selectFrom("app.memberships as m")
        .innerJoin("app.roles as r", (j) => j.onRef("r.tenant_id", "=", "m.tenant_id").onRef("r.id", "=", "m.role_id"))
        .select(["r.id", "r.key", "r.name", "r.permissions"])
        .where("m.tenant_id", "=", auth.tenantId)
        .where("m.user_id", "=", subjectId)
        .where("m.status", "=", "active")
        .executeTakeFirst();
      if (!found) throw new AppError("NOT_FOUND");
      const permissions = found.permissions as RolePermissions;
      return { role: found, rules: permissions.admin ? [] : await loadRules(trx, subjectId, found.id) };
    });
    let used: { key: string; name: string; kind: (typeof ruleKinds)[number] }[] = [];
    const p = role.permissions as RolePermissions;
    let result: "allow" | "scoped" | "deny";
    let scope: string | null = null;
    if ((capabilities as readonly string[]).includes(action)) {
      result = hasCapability(p, action as (typeof capabilities)[number]) ? "allow" : "deny";
    } else {
      const op = objectPermission(p, object);
      const v = op[action as "view" | "create" | "edit" | "delete"];
      if (typeof v === "boolean") result = v ? "allow" : "deny";
      else {
        const e = effective(p, rules, object, action as RuleOp);
        used = [...e.grants, ...e.limits].map(({ rule }) => ({ key: rule.key, name: rule.name, kind: rule.kind }));
        ({ result, scope } = summarizeEffective(e));
      }
    }
    return c.json({ result, scope, roleKey: role.key, roleName: role.name, rules: used }, 200);
  });
}
