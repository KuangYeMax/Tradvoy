// 登录、退出、我、切换公司、改密码、忘记密码（A-01/A-02/A-04/MT-05）。
import { clientMeta } from "../../http/client.ts";
import { loginById, loginByIp } from "../../http/limits.ts";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { deleteCookie, setCookie } from "hono/cookie";
import { sql } from "kysely";
import { config } from "../../config.ts";
import { requireAuth, requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError, fromDatabase } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { hashPassword, newToken, verifyPassword } from "../../http/secrets.ts";
import { asUser, inTenant } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";
import { loadMe, MeSchema } from "./me.ts";
import { assertPassword, policyOf } from "./password-policy.ts";

const tags = ["账号与登录"];

const login = defineRoute({
  method: "post",
  path: "/v1/auth/login",
  tags,
  public: true,
  summary: "账号密码登录（用户名或邮箱）",
  request: body(z.object({ identifier: z.string().trim().min(1).max(200), password: z.string().min(1).max(200) })),
  responses: { 200: json(MeSchema) },
});
const logout = defineRoute({ method: "post", path: "/v1/auth/logout", tags, summary: "退出登录", responses: { 200: json(Ok) } });
const me = defineRoute({ method: "get", path: "/v1/auth/me", tags, summary: "当前用户、公司、角色和权限", responses: { 200: json(MeSchema) } });
const switchTenant = defineRoute({
  method: "post",
  path: "/v1/auth/switch-tenant",
  tags,
  summary: "切换当前公司（MT-05）",
  request: body(z.object({ tenantId: z.uuid() })),
  responses: { 200: json(MeSchema) },
});
const changePassword = defineRoute({
  method: "post",
  path: "/v1/auth/password",
  tags,
  summary: "修改自己的密码（其他设备上的登录随之失效）",
  request: body(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) })),
  responses: { 200: json(Ok) },
});
const forgot = defineRoute({
  method: "post",
  path: "/v1/auth/forgot-password",
  tags,
  public: true,
  summary: "忘记密码：通过系统发信邮箱发送重置链接（A-02）",
  request: body(z.object({ identifier: z.string().trim().min(1).max(200) })),
  responses: { 200: json(Ok) },
});

export function authRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(login, async (c) => {
    const { identifier, password } = c.req.valid("json");
    // 限流在查账号、算摘要之前
    const idKey = identifier.toLowerCase();
    const ipKey = clientMeta(c).ip ?? "unknown";
    loginByIp.check(ipKey);
    loginById.check(idKey);
    const found = (await sql<{ user_id: string; password_hash: string | null }>`SELECT * FROM app.auth_lookup(${identifier})`.execute(db)).rows[0];
    const ok = await verifyPassword(password, found?.password_hash ?? null);
    if (!found || !ok) {
      loginByIp.fail(ipKey);
      loginById.fail(idKey);
      throw new AppError("AUTH_INVALID_CREDENTIALS");
    }
    loginById.reset(idKey);
    const { token, hash } = newToken();
    const meta = clientMeta(c);
    await sql`SELECT * FROM app.session_open(${found.user_id}, ${hash}, ${config.session.ttlSeconds}, ${meta.userAgent}, ${meta.ip}::inet)`
      .execute(db)
      .catch((e: unknown) => {
        throw fromDatabase(e);
      });
    setCookie(c, config.session.cookie, token, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      secure: config.publicOrigin.startsWith("https://"),
      maxAge: config.session.ttlSeconds,
    });
    const resolved = (
      await sql<{
        tenant_id: string | null;
        role_id: string | null;
        role_key: string | null;
        permissions: Record<string, unknown> | null;
        is_platform_admin: boolean;
      }>`SELECT * FROM app.session_resolve(${hash})`.execute(db)
    ).rows[0];
    const auth = {
      userId: found.user_id,
      tenantId: resolved.tenant_id,
      roleId: resolved.role_id,
      roleKey: resolved.role_key,
      permissions: resolved.permissions ?? {},
      isPlatformAdmin: resolved.is_platform_admin,
      via: "session" as const,
      sessionHash: hash,
    };
    c.var.log.info({ event: "auth.login", userId: found.user_id, tenantId: auth.tenantId }, "登录成功");
    return c.json(await loadMe(db, auth), 200);
  });

  app.openapi(logout, async (c) => {
    const auth = requireAuth(c);
    if (auth.sessionHash) await sql`SELECT app.session_close(${auth.sessionHash})`.execute(db);
    deleteCookie(c, config.session.cookie, { path: "/" });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(me, async (c) => c.json(await loadMe(db, requireAuth(c)), 200));

  app.openapi(switchTenant, async (c) => {
    const auth = requireAuth(c);
    if (!auth.sessionHash) throw new AppError("FORBIDDEN");
    const { tenantId } = c.req.valid("json");
    const switched = await asUser(
      db,
      auth.userId,
      async (trx) => (await sql<{ ok: boolean }>`SELECT app.session_switch(${auth.sessionHash}, ${tenantId}) AS ok`.execute(trx)).rows[0].ok,
    );
    if (!switched) throw new AppError("NOT_FOUND");
    const r = (
      await sql<{
        tenant_id: string;
        role_id: string;
        role_key: string;
        permissions: Record<string, unknown>;
      }>`SELECT * FROM app.session_resolve(${auth.sessionHash})`.execute(db)
    ).rows[0];
    return c.json(await loadMe(db, { ...auth, tenantId: r.tenant_id, roleId: r.role_id, roleKey: r.role_key, permissions: r.permissions }), 200);
  });

  app.openapi(changePassword, async (c) => {
    const auth = requireTenant(c);
    const { currentPassword, newPassword } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      const stored = (await sql<{ h: string | null }>`SELECT app.auth_password_of(${auth.userId}) AS h`.execute(trx)).rows[0].h;
      if (!(await verifyPassword(currentPassword, stored))) throw new AppError("AUTH_WRONG_PASSWORD");
      const tenant = await trx.selectFrom("app.tenants").select("settings").executeTakeFirstOrThrow();
      assertPassword(newPassword, policyOf(tenant.settings));
      await sql`SELECT app.auth_set_password(${auth.userId}, ${await hashPassword(newPassword)})`.execute(trx);
      await sql`SELECT app.sessions_revoke_self(${auth.sessionHash ?? null})`.execute(trx);
    });
    return c.json({ ok: true as const }, 200);
  });

  // 照对方：重置密码要靠系统发信。系统发信在 M3（邮箱）接入；未配置时如实提示，由管理员重置（A-08）。
  app.openapi(forgot, async () => {
    throw new AppError("MAIL_NOT_CONFIGURED");
  });
}
