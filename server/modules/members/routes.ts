// 用户管理（P-01–P-04、A-08）：本公司成员列表、直接新建、改角色 / 停用、移出、踢下线、重置密码。只有管理员能改；所有人能取成员下拉。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type ExpressionBuilder, sql } from "kysely";
import { requireAdmin, requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { hashPassword } from "../../http/secrets.ts";
import { inTenant } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import { assertPassword, policyOf } from "../auth/password-policy.ts";
import type { Deps } from "../deps.ts";
import { lockInvitationLifecycle } from "../invitations/lifecycle.ts";

const tags = ["用户与角色"];
export const Member = z
  .object({
    userId: z.string(),
    name: z.string(),
    email: z.string(),
    username: z.string().nullable(),
    roleId: z.string(),
    roleKey: z.string(),
    roleName: z.string(),
    status: z.enum(["active", "disabled"]),
    joinedAt: z.string(),
  })
  .openapi("Member");
const UserParam = z.object({ userId: z.uuid() });

const list = defineRoute({
  method: "get",
  path: "/v1/members",
  tags,
  summary: "成员列表：按姓名 / 用户名 / 邮箱搜，按角色、状态筛，分页（P-01）",
  request: {
    query: Paging.extend({
      page: z.coerce.number().int().min(1).max(1_000_000).default(1),
      q: z.string().trim().max(100).optional(),
      roleId: z.uuid().optional(),
      status: z.enum(["active", "disabled"]).optional(),
      sort: z.enum(["name", "-name", "joinedAt", "-joinedAt"]).default("joinedAt").describe("排序：姓名 / 加入时间，前缀 - 为倒序"),
    }),
  },
  responses: { 200: json(pageOf(Member, "MemberPage")) },
});
const options = defineRoute({
  method: "get",
  path: "/v1/members/options",
  tags,
  summary: "成员下拉（选负责人、参与人用）：按姓名 / 用户名 / 邮箱搜，最多取 limit 个；ids 指定的（已选中的）总会带上",
  request: {
    query: z.object({
      q: z.string().trim().max(100).optional(),
      status: z.enum(["active", "disabled"]).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      ids: z
        .string()
        .max(50 * 37)
        .optional()
        .describe("逗号分隔的成员编号"),
    }),
  },
  responses: {
    200: json(
      z
        .object({
          data: z.array(z.object({ id: z.string(), name: z.string(), status: z.string() })),
          hasMore: z.boolean().describe("还有更多匹配，需继续输入搜索"),
        })
        .openapi("MemberOptions"),
    ),
  },
});
const create = defineRoute({
  method: "post",
  path: "/v1/members",
  tags,
  summary: "新建成员：姓名、邮箱、初始密码、可选用户名、角色（P-02）",
  request: body(
    z.object({
      name: z.string().trim().min(1).max(80),
      email: z.email().max(200),
      username: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_.-]{2,40}$/)
        .optional(),
      password: z.string().max(200),
      roleId: z.uuid(),
    }),
  ),
  responses: { 201: json(z.object({ userId: z.string() })) },
});
const update = defineRoute({
  method: "patch",
  path: "/v1/members/{userId}",
  tags,
  summary: "改角色、停用 / 启用（P-02/P-03）",
  request: { params: UserParam, ...body(z.object({ roleId: z.uuid().optional(), status: z.enum(["active", "disabled"]).optional() })) },
  responses: { 200: json(Ok) },
});
const remove = defineRoute({
  method: "delete",
  path: "/v1/members/{userId}",
  tags,
  summary: "移出本公司（不能删自己、最后一个管理员、还挂着负责人 / 创建人的账号，P-04）",
  request: { params: UserParam },
  responses: { 200: json(Ok) },
});
const revoke = defineRoute({
  method: "post",
  path: "/v1/members/{userId}/revoke-sessions",
  tags,
  summary: "让此人现有登录全部失效（A-08）",
  request: { params: UserParam },
  responses: { 200: json(z.object({ revoked: z.number() })) },
});
const resetPassword = defineRoute({
  method: "post",
  path: "/v1/members/{userId}/reset-password",
  tags,
  summary: "重置密码，同时踢下线（A-08）",
  request: { params: UserParam, ...body(z.object({ newPassword: z.string().max(200) })) },
  responses: { 200: json(Ok) },
});

export function memberRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireAdmin(c);
    const { page, pageSize, q, roleId, status, sort } = c.req.valid("query");
    const desc = sort.startsWith("-");
    const sortCol = sort.replace("-", "") === "name" ? "u.name" : "m.created_at";
    // 取页和数总数分开（§2.3）：取页走 (tenant_id, 排序列) 的索引只读一页；不满一页时总数直接算出来，满页才另数一次（数的时候不连角色表，没搜索也不连用户表）
    const { rows, total } = await inTenant(db, auth, async (trx) => {
      let pageQ = trx
        .selectFrom("app.memberships as m")
        .innerJoin("app.users as u", "u.id", "m.user_id")
        .innerJoin("app.roles as r", "r.id", "m.role_id")
        .where("m.tenant_id", "=", auth.tenantId);
      let count = trx.selectFrom("app.memberships as m").where("m.tenant_id", "=", auth.tenantId);
      if (q) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const match = (eb: ExpressionBuilder<any, any>) =>
          eb.or([eb("u.name", "ilike", `%${q}%`), eb("u.email", "ilike", `%${q}%`), eb("u.username", "ilike", `%${q}%`)]);
        pageQ = pageQ.where(match);
        count = count.innerJoin("app.users as u", "u.id", "m.user_id").where(match) as unknown as typeof count;
      }
      if (roleId) {
        pageQ = pageQ.where("m.role_id", "=", roleId);
        count = count.where("m.role_id", "=", roleId);
      }
      if (status) {
        pageQ = pageQ.where("m.status", "=", status);
        count = count.where("m.status", "=", status);
      }
      const offset = (page - 1) * pageSize;
      const found = await pageQ
        .select([
          "u.id as userId",
          "u.name",
          "u.email",
          "u.username",
          "m.role_id as roleId",
          "r.key as roleKey",
          "r.name as roleName",
          "m.status",
          "m.created_at as joinedAt",
        ])
        .orderBy(sortCol, desc ? "desc" : "asc")
        .orderBy("u.id")
        .limit(pageSize)
        .offset(offset)
        .execute();
      if (found.length > 0 && found.length < pageSize) return { rows: found, total: offset + found.length };
      const n = await count.select(sql<string>`count(*)`.as("n")).executeTakeFirstOrThrow();
      return { rows: found, total: Number(n.n) };
    });
    return c.json(
      {
        data: rows.map(({ joinedAt, ...r }) => ({ ...r, joinedAt: new Date(joinedAt).toISOString() })),
        meta: { page, pageSize, total },
      },
      200,
    );
  });

  app.openapi(options, async (c) => {
    const auth = requireTenant(c);
    const { q, status, limit, ids } = c.req.valid("query");
    const wanted = (ids ?? "")
      .split(",")
      .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
      .slice(0, 50);
    const out = await inTenant(db, auth, async (trx) => {
      let qb = trx.selectFrom("app.memberships as m").innerJoin("app.users as u", "u.id", "m.user_id").select(["u.id", "u.name", "m.status"]);
      if (status) qb = qb.where("m.status", "=", status);
      if (q) {
        const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
        qb = qb.where((eb) => eb.or([eb("u.name", "ilike", like), eb("u.username", "ilike", like), eb("u.email", "ilike", like)]));
      }
      const rows = await qb
        .orderBy("u.name")
        .orderBy("u.id")
        .limit(limit + 1)
        .execute();
      const picked = wanted.length
        ? await trx
            .selectFrom("app.memberships as m")
            .innerJoin("app.users as u", "u.id", "m.user_id")
            .select(["u.id", "u.name", "m.status"])
            .where("m.user_id", "in", wanted)
            .execute()
        : [];
      const page = rows.slice(0, limit);
      const seen = new Set(page.map((r) => r.id));
      return { data: [...page, ...picked.filter((r) => !seen.has(r.id))], hasMore: rows.length > limit };
    });
    return c.json(out, 200);
  });

  app.openapi(create, async (c) => {
    const auth = requireAdmin(c);
    const v = c.req.valid("json");
    const userId = await inTenant(db, auth, async (trx) => {
      const t = await trx.selectFrom("app.tenants").select("settings").executeTakeFirstOrThrow();
      assertPassword(v.password, policyOf(t.settings));
      const id = (
        await sql<{
          id: string;
        }>`SELECT app.member_create(${v.email}, ${v.name}, ${v.username ?? null}, ${await hashPassword(v.password)}, ${v.roleId}) AS id`.execute(trx)
      ).rows[0].id;
      await audit(trx, auth, { action: "member.create", object: "members", recordId: id, changes: { email: v.email, roleId: v.roleId } }, c.var.requestId);
      return id;
    });
    return c.json({ userId }, 201);
  });

  app.openapi(update, async (c) => {
    const auth = requireAdmin(c);
    const { userId } = c.req.valid("param");
    const v = c.req.valid("json");
    if (userId === auth.userId && v.status === "disabled") throw new AppError("CANNOT_REMOVE_SELF");
    await inTenant(db, auth, async (trx) => {
      const before = await trx.selectFrom("app.memberships").select(["role_id", "status"]).where("user_id", "=", userId).executeTakeFirst();
      if (!before) throw new AppError("NOT_FOUND");
      if (Object.keys(v).length === 0) return;
      await trx
        .updateTable("app.memberships")
        .set({ ...(v.roleId ? { role_id: v.roleId } : {}), ...(v.status ? { status: v.status } : {}) })
        .where("user_id", "=", userId)
        .execute();
      await audit(trx, auth, { action: "member.update", object: "members", recordId: userId, changes: { before, after: v } }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(remove, async (c) => {
    const auth = requireAdmin(c);
    const { userId } = c.req.valid("param");
    if (userId === auth.userId) throw new AppError("CANNOT_REMOVE_SELF");
    await inTenant(db, auth, async (trx) => {
      await lockInvitationLifecycle(trx, auth.tenantId);
      const member = await trx
        .selectFrom("app.memberships as m")
        .innerJoin("app.users as u", "u.id", "m.user_id")
        .select("u.email")
        .where("m.user_id", "=", userId)
        .executeTakeFirst();
      if (!member) throw new AppError("NOT_FOUND");
      const r = await trx.deleteFrom("app.memberships").where("user_id", "=", userId).executeTakeFirst();
      if (!r.numDeletedRows) throw new AppError("NOT_FOUND");
      await trx
        .updateTable("app.invitations")
        .set({ revoked_at: new Date() })
        .where("email", "=", member.email)
        .where("accepted_at", "is", null)
        .where("revoked_at", "is", null)
        .execute();
      await audit(trx, auth, { action: "member.remove", object: "members", recordId: userId }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(revoke, async (c) => {
    const auth = requireAdmin(c);
    const { userId } = c.req.valid("param");
    const revoked = await inTenant(db, auth, async (trx) => {
      const n = (await sql<{ n: number }>`SELECT app.sessions_revoke_member(${userId}) AS n`.execute(trx)).rows[0].n;
      await audit(trx, auth, { action: "member.revokeSessions", object: "members", recordId: userId, changes: { revoked: n } }, c.var.requestId);
      return n;
    });
    return c.json({ revoked }, 200);
  });

  app.openapi(resetPassword, async (c) => {
    const auth = requireAdmin(c);
    const { userId } = c.req.valid("param");
    const { newPassword } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      const t = await trx.selectFrom("app.tenants").select("settings").executeTakeFirstOrThrow();
      assertPassword(newPassword, policyOf(t.settings));
      await sql`SELECT app.auth_set_password(${userId}, ${await hashPassword(newPassword)})`.execute(trx);
      await sql`SELECT app.sessions_revoke_member(${userId})`.execute(trx);
      await audit(trx, auth, { action: "member.resetPassword", object: "members", recordId: userId }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });
}
