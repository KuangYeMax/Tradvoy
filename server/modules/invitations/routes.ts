// 邀请加入（A-03）：管理员按邮箱发邀请并选角色；链接一次有效、7 天过期；可重发、撤销、复制链接。
// 公开接口：凭令牌查看邀请、接受邀请（新账号设姓名和密码；已有账号通常先登录，无活跃公司的老账号用原密码）。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { setCookie } from "hono/cookie";
import { sql } from "kysely";
import { clientMeta } from "../../http/client.ts";
import { releaseLogin, reserveLogin } from "../../http/limits.ts";
import { config } from "../../config.ts";
import { requireAdmin } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { hashPassword, newToken, tokenHash, verifyPassword } from "../../http/secrets.ts";
import { asUser, inTenant, type Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import { assertPassword, policyOf } from "../auth/password-policy.ts";
import type { Deps } from "../deps.ts";
import { lockInvitationLifecycle } from "./lifecycle.ts";

const tags = ["用户与角色"];
export const Invitation = z
  .object({
    id: z.string(),
    email: z.string(),
    roleId: z.string(),
    roleKey: z.string(),
    roleName: z.string(),
    createdAt: z.string(),
    expiresAt: z.string(),
  })
  .openapi("Invitation");
const WithLink = z.object({ invitation: Invitation, link: z.string() }).openapi("InvitationWithLink");
const IdParam = z.object({ id: z.uuid() });
// 令牌只放请求体和链接的 # 片段：路径、查询串都会进应用和接入层日志（§2.4.3），# 片段浏览器不发给服务器。
const Token = z.string().min(20).max(100);

export const inviteLink = (token: string) => `${config.publicOrigin}/invite#${token}`;

const list = defineRoute({
  method: "get",
  path: "/v1/invitations",
  tags,
  summary: "待接受及已过期的邀请（按页）",
  request: { query: Paging.extend({ page: z.coerce.number().int().min(1).max(1_000_000).default(1) }) },
  responses: { 200: json(pageOf(Invitation, "InvitationPage")) },
});
const create = defineRoute({
  method: "post",
  path: "/v1/invitations",
  tags,
  summary: "邀请用户（只对当前公司有效）",
  request: body(z.object({ email: z.email().max(200), roleId: z.uuid() })),
  responses: { 201: json(WithLink) },
});
const resend = defineRoute({
  method: "post",
  path: "/v1/invitations/{id}/resend",
  tags,
  summary: "重发：旧链接作废，生成新链接并重新计 7 天",
  request: { params: IdParam },
  responses: { 200: json(WithLink) },
});
const revoke = defineRoute({
  method: "post",
  path: "/v1/invitations/{id}/revoke",
  tags,
  summary: "撤销邀请",
  request: { params: IdParam },
  responses: { 200: json(Ok) },
});
export const InvitationPeek = z
  .object({ tenantName: z.string(), email: z.string(), roleKey: z.string(), hasAccount: z.boolean(), requiresExistingPassword: z.boolean() })
  .openapi("InvitationPeek");
const peek = defineRoute({
  method: "post",
  path: "/v1/public/invitations/peek",
  tags,
  public: true,
  summary: "凭链接查看邀请",
  request: body(z.object({ token: Token })),
  responses: { 200: json(InvitationPeek) },
});
const accept = defineRoute({
  method: "post",
  path: "/v1/public/invitations/accept",
  tags,
  public: true,
  summary: "接受邀请",
  request: body(z.object({ token: Token, name: z.string().trim().max(80).optional(), password: z.string().max(200).optional() })),
  responses: { 200: json(z.object({ tenantId: z.string() })) },
});

async function issue(trx: Trx, tenantId: string, invitedBy: string, email: string, roleId: string) {
  const member = await trx
    .selectFrom("app.memberships as m")
    .innerJoin("app.users as u", "u.id", "m.user_id")
    .select("u.id")
    .where("u.email", "=", email)
    .executeTakeFirst();
  if (member) throw new AppError("ALREADY_MEMBER");
  const { token, hash } = newToken();
  const row = await trx
    .insertInto("app.invitations")
    .values({ tenant_id: tenantId, email, role_id: roleId, token_hash: hash, invited_by: invitedBy, expires_at: sql<Date>`now() + interval '7 days'` })
    .returning(["id", "email", "role_id", "created_at", "expires_at"])
    .executeTakeFirstOrThrow();
  const role = await trx.selectFrom("app.roles").select(["key", "name"]).where("tenant_id", "=", tenantId).where("id", "=", roleId).executeTakeFirstOrThrow();
  return { invitation: shape({ ...row, role_key: role.key, role_name: role.name }), link: inviteLink(token) };
}

function shape(r: { id: string; email: string; role_id: string; role_key: string; role_name: string; created_at: Date; expires_at: Date }) {
  return {
    id: r.id,
    email: r.email,
    roleId: r.role_id,
    roleKey: r.role_key,
    roleName: r.role_name,
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
  };
}

export function invitationRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireAdmin(c);
    const { page, pageSize } = c.req.valid("query");
    const result = await inTenant(db, auth, async (trx) => {
      const pending = trx
        .selectFrom("app.invitations as i")
        .where("i.tenant_id", "=", auth.tenantId)
        .where("i.accepted_at", "is", null)
        .where("i.revoked_at", "is", null);
      const rows = await pending
        .innerJoin("app.roles as r", (join) => join.onRef("r.tenant_id", "=", "i.tenant_id").onRef("r.id", "=", "i.role_id"))
        .select(["i.id", "i.email", "i.role_id", "r.key as role_key", "r.name as role_name", "i.created_at", "i.expires_at"])
        .orderBy("i.created_at", "desc")
        .orderBy("i.id", "desc")
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .execute();
      const { total } = await pending.select(sql<string>`count(*)`.as("total")).executeTakeFirstOrThrow();
      return { data: rows.map(shape), meta: { page, pageSize, total: Number(total) } };
    });
    return c.json(result, 200);
  });

  app.openapi(create, async (c) => {
    const auth = requireAdmin(c);
    const { email, roleId } = c.req.valid("json");
    const out = await inTenant(db, auth, async (trx) => {
      await lockInvitationLifecycle(trx, auth.tenantId);
      const res = await issue(trx, auth.tenantId, auth.userId, email, roleId);
      await audit(trx, auth, { action: "invitation.create", object: "invitations", recordId: res.invitation.id, changes: { email, roleId } }, c.var.requestId);
      return res;
    });
    return c.json(out, 201);
  });

  app.openapi(resend, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const out = await inTenant(db, auth, async (trx) => {
      await lockInvitationLifecycle(trx, auth.tenantId);
      const old = await trx
        .updateTable("app.invitations")
        .set({ revoked_at: new Date() })
        .where("id", "=", id)
        .where("accepted_at", "is", null)
        .where("revoked_at", "is", null)
        .returning(["email", "role_id"])
        .executeTakeFirst();
      if (!old) throw new AppError("NOT_FOUND");
      const res = await issue(trx, auth.tenantId, auth.userId, old.email, old.role_id);
      await audit(trx, auth, { action: "invitation.resend", object: "invitations", recordId: res.invitation.id, changes: { replaced: id } }, c.var.requestId);
      return res;
    });
    return c.json(out, 200);
  });

  app.openapi(revoke, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      const r = await trx
        .updateTable("app.invitations")
        .set({ revoked_at: new Date() })
        .where("id", "=", id)
        .where("accepted_at", "is", null)
        .where("revoked_at", "is", null)
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new AppError("NOT_FOUND");
      await audit(trx, auth, { action: "invitation.revoke", object: "invitations", recordId: id }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(peek, async (c) => {
    const { token } = c.req.valid("json");
    const r = (
      await sql<{
        tenant_name: string;
        email: string;
        role_key: string;
        has_account: boolean;
        requires_existing_password: boolean;
      }>`SELECT * FROM app.invitation_peek(${tokenHash(token)})`.execute(db)
    ).rows[0];
    if (!r) throw new AppError("INVITATION_INVALID");
    return c.json(
      { tenantName: r.tenant_name, email: r.email, roleKey: r.role_key, hasAccount: r.has_account, requiresExistingPassword: r.requires_existing_password },
      200,
    );
  });

  app.openapi(accept, async (c) => {
    const { token, name, password } = c.req.valid("json");
    const digest = tokenHash(token);
    const auth = c.var.auth;
    const userId = auth?.userId ?? null;
    const session = userId ? null : newToken();
    const recovery =
      !userId && password
        ? (await sql<{ email: string; password_hash: string | null }>`SELECT * FROM app.invitation_recovery_lookup(${digest})`.execute(db)).rows[0]
        : undefined;
    const meta = clientMeta(c);
    const keys = recovery ? await reserveLogin(db, meta.ip ?? "unknown", recovery.email) : null;
    if (recovery && !(await verifyPassword(password!, recovery.password_hash))) throw new AppError("AUTH_WRONG_PASSWORD");

    const r = await asUser(db, userId, async (trx) => {
      let hash: string | null = null;
      if (password && !recovery && !userId) {
        // 注册规则仍与目标公司状态一起锁定；恢复原账号的摘要校验不占数据库连接。
        await sql`SELECT app.invitation_lock_for_accept(${digest})`.execute(trx);
        const registration = (await sql<{ policy: unknown }>`SELECT policy FROM app.invitation_registration_policy(${digest})`.execute(trx)).rows[0];
        if (registration) {
          assertPassword(password, policyOf({ passwordPolicy: registration.policy }));
          hash = await hashPassword(password);
        }
      }
      const accepted = (
        await sql<{ user_id: string; tenant_id: string }>`SELECT * FROM app.invitation_accept(
          ${digest}, ${name ?? null}, ${hash}, ${recovery?.password_hash ?? null}, ${session?.hash ?? null}, ${config.session.ttlSeconds}, ${meta.userAgent}, ${meta.ip}::inet
        )`.execute(trx)
      ).rows[0];
      if (auth?.sessionHash) {
        const switched = await sql<{ ok: boolean }>`SELECT app.session_switch(${auth.sessionHash}, ${accepted.tenant_id}) AS ok`.execute(trx);
        if (!switched.rows[0]?.ok) throw new AppError("AUTH_REQUIRED");
      }
      if (keys) await releaseLogin(trx, keys);
      return accepted;
    });
    if (session) {
      // 事务提交成功才发 Cookie。
      setCookie(c, config.session.cookie, session.token, {
        httpOnly: true,
        sameSite: "Lax",
        path: "/",
        secure: config.publicOrigin.startsWith("https://"),
        maxAge: config.session.ttlSeconds,
      });
    }
    return c.json({ tenantId: r.tenant_id }, 200);
  });
}
