// 鉴权：会话 Cookie（网页）或 Authorization: Bearer tvk_…（个人 API 密钥，A-07）。解析结果放进 c.var.auth。
import { getCookie } from "hono/cookie";
import { sql, type Kysely } from "kysely";
import type { Context, MiddlewareHandler } from "hono";
import type { RolePermissions } from "../../shared/permissions.ts";
import { config } from "../config.ts";
import type { DB } from "../db/schema.ts";
import type { AppEnv, Auth } from "./env.ts";
import { AppError } from "./errors.ts";
import { tokenHash } from "./secrets.ts";

type Resolved = {
  user_id: string;
  tenant_id: string | null;
  role_id: string | null;
  role_key: string | null;
  permissions: RolePermissions | null;
  is_platform_admin?: boolean;
  locale: string | null;
};

export const API_KEY_PREFIX = "tvk_";

/** 不要求、也不核对公司绑定的身份入口（MT-05 的必要例外）；和前端 web/src/lib/api.ts 的同名白名单一致。 */
export const IDENTITY_PATHS = new Set(["/v1/auth/login", "/v1/auth/logout", "/v1/auth/me", "/v1/auth/switch-tenant", "/v1/auth/forgot-password"]);

export function authMiddleware(db: Kysely<DB>): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("auth", null);
    const bearer = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const cookie = getCookie(c, config.session.cookie);
    let row: Resolved | undefined;
    let via: Auth["via"] = "session";
    if (bearer?.startsWith(API_KEY_PREFIX)) {
      via = "apiKey";
      row = (await sql<Resolved>`SELECT * FROM app.api_key_resolve(${tokenHash(bearer)})`.execute(db)).rows[0];
    } else if (cookie) {
      row = (await sql<Resolved>`SELECT * FROM app.session_resolve(${tokenHash(cookie)})`.execute(db)).rows[0];
    }
    if (row) {
      c.set("auth", {
        userId: row.user_id,
        tenantId: row.tenant_id,
        roleId: row.role_id,
        roleKey: row.role_key,
        permissions: row.permissions ?? {},
        isPlatformAdmin: Boolean(row.is_platform_admin),
        via,
        sessionHash: via === "session" && cookie ? tokenHash(cookie) : undefined,
        boundTenant: c.req.header("x-tenant-id") || undefined,
      });
      if (row.locale) c.set("locale", row.locale);
      c.set("log", c.var.log.child({ tenantId: row.tenant_id, userId: row.user_id }));
    }
    // 界面所示公司（X-Tenant-Id，网页每个请求都带）必须等于会话当前公司：别的标签页切了公司后，旧标签页的读写一律拒绝，不会落到另一家公司。
    const bound = c.req.header("x-tenant-id");
    // 只有身份入口（登录、退出、取身份、切公司、忘记密码）不核对：旧标签页要靠它们恢复。其余（含改密码）都核对；requireTenant 里再核一次。
    if (bound && row && bound !== row.tenant_id && !IDENTITY_PATHS.has(c.req.path)) throw new AppError("TENANT_MISMATCH");
    // 网页会话的写请求必须同源（Cookie 是 SameSite=Lax，再校验一次 Origin 防跨站请求伪造）
    if (via === "session" && cookie && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin && origin !== config.publicOrigin && origin !== new URL(c.req.url).origin) throw new AppError("FORBIDDEN");
    }
    await next();
  };
}

export function requireAuth(c: Context<AppEnv>): Auth {
  const auth = c.var.auth;
  if (!auth) throw new AppError("AUTH_REQUIRED");
  return auth;
}

/** 需要真实的网页会话（API 密钥没有“当前设备”，不能管理登录设备）。 */
export function requireSession(c: Context<AppEnv>): Auth & { sessionHash: string } {
  const auth = requireAuth(c);
  if (auth.via !== "session" || !auth.sessionHash) throw new AppError("FORBIDDEN");
  return auth as Auth & { sessionHash: string };
}

/** 需要当前公司（业务接口的共同守卫）。网页会话必须带 X-Tenant-Id 且等于会话当前公司（MT-05）：
 * 没绑定的请求不知道是哪个页面发的，绑定过期（别的标签页切了公司）的请求属于旧公司，一律拒绝。 */
export function requireTenant(c: Context<AppEnv>): Auth & { tenantId: string } {
  const auth = requireAuth(c);
  if (!auth.tenantId) throw new AppError("FORBIDDEN");
  if (auth.via === "session" && !auth.boundTenant) throw new AppError("TENANT_UNBOUND");
  if (auth.boundTenant && auth.boundTenant !== auth.tenantId) throw new AppError("TENANT_MISMATCH");
  return auth as Auth & { tenantId: string };
}

export function requireAdmin(c: Context<AppEnv>): Auth & { tenantId: string } {
  const auth = requireTenant(c);
  if (!auth.permissions.admin) throw new AppError("FORBIDDEN");
  return auth;
}

export function requirePlatformAdmin(c: Context<AppEnv>): Auth {
  const auth = requireAuth(c);
  if (!auth.isPlatformAdmin || auth.via !== "session") throw new AppError("FORBIDDEN");
  return auth;
}
