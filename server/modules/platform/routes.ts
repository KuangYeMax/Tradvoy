// 平台管理员（MT-06）：公司开通列表、开通公司（给第一个管理员发邀请）、停用 / 启用。看不到任何公司的业务数据。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { requirePlatformAdmin } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { newToken } from "../../http/secrets.ts";
import { asUser } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";
import { inviteLink } from "../invitations/routes.ts";

const tags = ["平台"];
export const PlatformTenant = z
  .object({
    id: z.string(),
    no: z.number(),
    name: z.string(),
    status: z.string(),
    defaultLocale: z.string(),
    timeZone: z.string(),
    currency: z.string(),
    createdAt: z.string(),
    memberCount: z.number(),
    firstAdminEmail: z.string().nullable(),
    pendingAdminEmail: z.string().nullable(),
  })
  .openapi("PlatformTenant");

const list = defineRoute({
  method: "get",
  path: "/v1/platform/tenants",
  tags,
  summary: "公司开通列表：按名称 / 编号搜、按状态筛，服务端分页",
  request: {
    query: Paging.extend({
      page: z.coerce.number().int().min(1).max(1_000_000).default(1),
      q: z.string().trim().max(100).optional(),
      status: z.enum(["active", "disabled"]).optional(),
    }),
  },
  responses: { 200: json(pageOf(PlatformTenant, "PlatformTenantPage")) },
});
const provision = defineRoute({
  method: "post",
  path: "/v1/platform/tenants",
  tags,
  summary: "开通公司：复制出厂默认选项与角色，审批默认关，给第一个管理员发邀请",
  request: body(
    z.object({
      name: z.string().trim().min(1).max(120),
      defaultLocale: z.string().max(10).default("zh-CN"),
      timeZone: z.string().max(60).default("Asia/Shanghai"),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .default("CNY"),
      adminEmail: z.email().max(200),
    }),
  ),
  responses: { 201: json(z.object({ id: z.string(), link: z.string() })) },
});
const setStatus = defineRoute({
  method: "post",
  path: "/v1/platform/tenants/{id}/status",
  tags,
  summary: "停用 / 启用公司",
  request: { params: z.object({ id: z.uuid() }), ...body(z.object({ status: z.enum(["active", "disabled"]) })) },
  responses: { 200: json(Ok) },
});

type Row = {
  id: string;
  no: number;
  name: string;
  status: string;
  default_locale: string;
  time_zone: string;
  currency: string;
  created_at: Date;
  member_count: number;
  first_admin_email: string | null;
  pending_admin_email: string | null;
  total: number;
};

export function platformRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requirePlatformAdmin(c);
    const { page, pageSize, q, status } = c.req.valid("query");
    const rows = await asUser(
      db,
      auth.userId,
      async (trx) =>
        (
          await sql<
            Row | { id: null; total: number }
          >`SELECT * FROM app.platform_list_tenants(${q ?? null}, ${status ?? null}, ${pageSize}, ${(page - 1) * pageSize})`.execute(trx)
        ).rows,
    );
    return c.json(
      {
        data: rows
          .filter((r) => r.id !== null)
          .map((r) => ({
            id: r.id,
            no: r.no,
            name: r.name,
            status: r.status,
            defaultLocale: r.default_locale,
            timeZone: r.time_zone,
            currency: r.currency,
            createdAt: new Date(r.created_at).toISOString(),
            memberCount: r.member_count,
            firstAdminEmail: r.first_admin_email,
            pendingAdminEmail: r.pending_admin_email,
          })),
        meta: { page, pageSize, total: rows[0]?.total ?? 0 },
      },
      200,
    );
  });

  app.openapi(provision, async (c) => {
    const auth = requirePlatformAdmin(c);
    const v = c.req.valid("json");
    const { token, hash } = newToken();
    const id = await asUser(
      db,
      auth.userId,
      async (trx) =>
        (
          await sql<{
            id: string;
          }>`SELECT app.platform_provision_tenant(${v.name}, ${v.defaultLocale}, ${v.timeZone}, ${v.currency}, ${v.adminEmail}, ${hash}) AS id`.execute(trx)
        ).rows[0].id,
    );
    c.var.log.info({ event: "platform.provision", tenantId: id }, "开通公司");
    return c.json({ id, link: inviteLink(token) }, 201);
  });

  app.openapi(setStatus, async (c) => {
    const auth = requirePlatformAdmin(c);
    const { id } = c.req.valid("param");
    const { status } = c.req.valid("json");
    await asUser(db, auth.userId, (trx) => sql`SELECT app.platform_set_tenant_status(${id}, ${status})`.execute(trx));
    return c.json({ ok: true as const }, 200);
  });
}
