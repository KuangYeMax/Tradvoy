// 个人资料、外观与语言（A-04/A-05/I18N-02）和个人 API 密钥（A-07：明文只在生成时显示一次）。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { requireTenant } from "../../http/auth.ts";
import { API_KEY_PREFIX } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { newToken } from "../../http/secrets.ts";
import { inTenant } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";

const tags = ["个人设置"];
export const ApiKey = z
  .object({ id: z.string(), name: z.string(), last4: z.string(), createdAt: z.string(), lastUsedAt: z.string().nullable(), expiresAt: z.string().nullable() })
  .openapi("ApiKey");

const patchMe = defineRoute({
  method: "patch",
  path: "/v1/me",
  tags,
  summary: "改姓名、界面语言、外观（浅色 / 深色 / 跟随系统，默认 / 紧凑）",
  request: body(
    z.object({
      name: z.string().trim().min(1).max(80).optional(),
      locale: z.enum(["zh-CN", "zh-TW", "en-US", "ja-JP", "ko-KR", "de-DE", "fr-FR", "es-ES", "pt-BR", "ru-RU", "id-ID", "vi-VN"]).nullable().optional(),
      appearance: z.object({ mode: z.enum(["light", "dark", "system"]).optional(), density: z.enum(["default", "compact"]).optional() }).optional(),
    }),
  ),
  responses: { 200: json(Ok) },
});
const listKeys = defineRoute({
  method: "get",
  path: "/v1/me/api-keys",
  tags,
  summary: "我的未吊销 API 密钥（按页）",
  request: { query: Paging.extend({ page: z.coerce.number().int().min(1).max(1_000_000).default(1) }) },
  responses: { 200: json(pageOf(ApiKey, "ApiKeyPage")) },
});
const createKey = defineRoute({
  method: "post",
  path: "/v1/me/api-keys",
  tags,
  summary: "生成 API 密钥（明文只返回这一次）",
  request: body(z.object({ name: z.string().trim().min(1).max(80), expiresInDays: z.number().int().min(1).max(3650).nullable().default(null) })),
  responses: { 201: json(z.object({ key: ApiKey, token: z.string() })) },
});
const revokeKey = defineRoute({
  method: "delete",
  path: "/v1/me/api-keys/{id}",
  tags,
  summary: "吊销 API 密钥",
  request: { params: z.object({ id: z.uuid() }) },
  responses: { 200: json(Ok) },
});

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function meRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(patchMe, async (c) => {
    const auth = requireTenant(c);
    const v = c.req.valid("json");
    if (Object.keys(v).length === 0) return c.json({ ok: true as const }, 200);
    await inTenant(db, auth, async (trx) => {
      if (v.name === undefined && v.locale === undefined && v.appearance === undefined) return;
      await trx
        .updateTable("app.users")
        .set((eb) => ({
          ...(v.name && { name: v.name }),
          ...(v.locale !== undefined && { locale: v.locale }),
          // PostgreSQL 对最新行版本合并，不用先读再写覆盖其他请求修改的键。
          ...(v.appearance && { appearance: sql<string>`${eb.ref("appearance")} || ${JSON.stringify(v.appearance)}::jsonb` }),
        }))
        .where("id", "=", auth.userId)
        .execute();
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(listKeys, async (c) => {
    const auth = requireTenant(c);
    const { page, pageSize } = c.req.valid("query");
    const result = await inTenant(db, auth, async (trx) => {
      const ownKeys = trx.selectFrom("app.api_keys").where("tenant_id", "=", auth.tenantId).where("user_id", "=", auth.userId).where("revoked_at", "is", null);
      const rows = await ownKeys
        .select(["id", "name", "last4", "created_at", "last_used_at", "expires_at"])
        .orderBy("created_at", "desc")
        .orderBy("id", "desc")
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .execute();
      const { total } = await ownKeys.select(sql<string>`count(*)`.as("total")).executeTakeFirstOrThrow();
      return {
        data: rows.map((r) => ({
          id: r.id,
          name: r.name,
          last4: r.last4,
          createdAt: iso(r.created_at)!,
          lastUsedAt: iso(r.last_used_at),
          expiresAt: iso(r.expires_at),
        })),
        meta: { page, pageSize, total: Number(total) },
      };
    });
    return c.json(result, 200);
  });

  app.openapi(createKey, async (c) => {
    const auth = requireTenant(c);
    if (auth.via !== "session") throw new AppError("FORBIDDEN");
    const { name, expiresInDays } = c.req.valid("json");
    const { token, hash } = newToken(API_KEY_PREFIX);
    const r = await inTenant(db, auth, async (trx) => {
      const row = await trx
        .insertInto("app.api_keys")
        .values({
          tenant_id: auth.tenantId,
          user_id: auth.userId,
          name,
          token_hash: hash,
          last4: token.slice(-4),
          expires_at: expiresInDays ? new Date(Date.now() + expiresInDays * 86400_000) : null,
        })
        .returning(["id", "name", "last4", "created_at", "last_used_at", "expires_at"])
        .executeTakeFirstOrThrow();
      await audit(trx, auth, { action: "apiKey.create", object: "api_keys", recordId: row.id, changes: { name } }, c.var.requestId);
      return row;
    });
    return c.json(
      { key: { id: r.id, name: r.name, last4: r.last4, createdAt: iso(r.created_at)!, lastUsedAt: null, expiresAt: iso(r.expires_at) }, token },
      201,
    );
  });

  app.openapi(revokeKey, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      const r = await trx
        .updateTable("app.api_keys")
        .set({ revoked_at: new Date() })
        .where("id", "=", id)
        .where("user_id", "=", auth.userId)
        .where("revoked_at", "is", null)
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new AppError("NOT_FOUND");
      await audit(trx, auth, { action: "apiKey.revoke", object: "api_keys", recordId: id }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });
}
