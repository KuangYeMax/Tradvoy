// 登录过的设备（A-06）：本人看自己的有效会话，退出某一个或除当前外的全部。会话表只经定义者函数访问。
// 只接受网页会话：API 密钥没有当前设备，用它“退出其他设备”会把所有会话都退掉。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { requireSession } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { asUser } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";

const tags = ["个人"];
export const Session = z
  .object({ id: z.string(), userAgent: z.string().nullable(), ip: z.string().nullable(), createdAt: z.string(), lastSeenAt: z.string(), current: z.boolean() })
  .openapi("Session");

const list = defineRoute({
  method: "get",
  path: "/v1/me/sessions",
  tags,
  summary: "登录过的设备：本人的有效会话（当前设备排第一）；API 密钥调用返回 403",
  responses: { 200: json(z.object({ data: z.array(Session) })), 403: { description: "不是网页会话（API 密钥）" } },
});
const revokeOne = defineRoute({
  method: "delete",
  path: "/v1/me/sessions/{id}",
  tags,
  summary: "退出某一台设备",
  request: { params: z.object({ id: z.uuid() }) },
  responses: { 200: json(Ok) },
});
const revokeOthers = defineRoute({
  method: "post",
  path: "/v1/me/sessions/revoke-others",
  tags,
  summary: "退出除当前设备外的所有设备",
  responses: { 200: json(z.object({ ok: z.literal(true), revoked: z.number() })) },
});

type Row = { id: string; user_agent: string | null; ip: string | null; created_at: Date; last_seen_at: Date; current: boolean };

export function sessionRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireSession(c);
    const rows = await asUser(db, auth.userId, async (trx) => (await sql<Row>`SELECT * FROM app.sessions_of_user(${auth.sessionHash})`.execute(trx)).rows);
    const data = rows.map((r) => ({
      id: r.id,
      userAgent: r.user_agent,
      ip: r.ip,
      createdAt: r.created_at.toISOString(),
      lastSeenAt: r.last_seen_at.toISOString(),
      current: r.current,
    }));
    return c.json({ data }, 200);
  });
  app.openapi(revokeOne, async (c) => {
    const auth = requireSession(c);
    const n = await asUser(
      db,
      auth.userId,
      async (trx) => (await sql<{ n: number }>`SELECT app.session_revoke_own(${c.req.valid("param").id}) AS n`.execute(trx)).rows[0]?.n ?? 0,
    );
    if (!n) throw new AppError("NOT_FOUND");
    return c.json({ ok: true as const }, 200);
  });
  app.openapi(revokeOthers, async (c) => {
    const auth = requireSession(c);
    const n = await asUser(
      db,
      auth.userId,
      async (trx) => (await sql<{ n: number }>`SELECT app.sessions_revoke_self(${auth.sessionHash}) AS n`.execute(trx)).rows[0]?.n ?? 0,
    );
    return c.json({ ok: true as const, revoked: n }, 200);
  });
}
