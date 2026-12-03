// 公司信息与通用设置（MT-01、MT-09、AP-14、A-06）：名称、语言、时区、币种、地址、税号、Logo；启用审批开关（默认关）；密码规则。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireAdmin, requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { body, defineRoute, json, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import { audit, diff } from "../audit/audit.ts";
import { policyOf } from "../auth/password-policy.ts";
import type { Deps } from "../deps.ts";

const tags = ["公司"];
export const Tenant = z
  .object({
    id: z.string(),
    no: z.number(),
    name: z.string(),
    defaultLocale: z.string(),
    timeZone: z.string(),
    currency: z.string(),
    status: z.string(),
    address: z.string(),
    taxId: z.string(),
    logoAttachmentId: z.string().nullable(),
    approvalsEnabled: z.boolean(),
    passwordPolicy: z.object({ minLength: z.number(), requireLetterAndDigit: z.boolean() }),
  })
  .openapi("Tenant");
const locales = ["zh-CN", "zh-TW", "en-US", "ja-JP", "ko-KR", "de-DE", "fr-FR", "es-ES", "pt-BR", "ru-RU", "id-ID", "vi-VN"] as const;

const get = defineRoute({ method: "get", path: "/v1/tenant", tags, summary: "当前公司信息", responses: { 200: json(Tenant) } });
const patch = defineRoute({
  method: "patch",
  path: "/v1/tenant",
  tags,
  summary: "修改公司信息 / 通用设置（管理员）",
  request: body(
    z.object({
      name: z.string().trim().min(1).max(120).optional(),
      defaultLocale: z.enum(locales).optional(),
      timeZone: z
        .string()
        .max(60)
        .refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC", "无效的时区")
        .optional(),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .optional(),
      address: z.string().max(500).optional(),
      taxId: z.string().max(60).optional(),
      logoAttachmentId: z.uuid().nullable().optional(),
      approvalsEnabled: z.boolean().optional(),
      passwordPolicy: z.object({ minLength: z.number().int().min(6).max(64), requireLetterAndDigit: z.boolean() }).optional(),
    }),
  ),
  responses: { 200: json(Tenant) },
});

type Row = {
  id: string;
  no: number;
  name: string;
  default_locale: string;
  time_zone: string;
  currency: string;
  status: string;
  address: string;
  tax_id: string;
  logo_attachment_id: string | null;
  approvals_enabled: boolean;
  settings: Record<string, unknown>;
};
const shape = (t: Row) => ({
  id: t.id,
  no: t.no,
  name: t.name,
  defaultLocale: t.default_locale,
  timeZone: t.time_zone,
  currency: t.currency,
  status: t.status,
  address: t.address,
  taxId: t.tax_id,
  logoAttachmentId: t.logo_attachment_id,
  approvalsEnabled: t.approvals_enabled,
  passwordPolicy: policyOf(t.settings),
});
const cols = [
  "id",
  "no",
  "name",
  "default_locale",
  "time_zone",
  "currency",
  "status",
  "address",
  "tax_id",
  "logo_attachment_id",
  "approvals_enabled",
  "settings",
] as const;

export function tenantRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(get, async (c) => {
    const auth = requireTenant(c);
    const t = await inTenant(db, auth, (trx) => trx.selectFrom("app.tenants").select(cols).executeTakeFirstOrThrow());
    return c.json(shape(t), 200);
  });

  app.openapi(patch, async (c) => {
    const auth = requireAdmin(c);
    const v = c.req.valid("json");
    const t = await inTenant(db, auth, async (trx) => {
      const before = await trx.selectFrom("app.tenants").select(cols).executeTakeFirstOrThrow();
      const set = {
        ...(v.name !== undefined && { name: v.name }),
        ...(v.defaultLocale && { default_locale: v.defaultLocale }),
        ...(v.timeZone && { time_zone: v.timeZone }),
        ...(v.currency && { currency: v.currency }),
        ...(v.address !== undefined && { address: v.address }),
        ...(v.taxId !== undefined && { tax_id: v.taxId }),
        ...(v.logoAttachmentId !== undefined && { logo_attachment_id: v.logoAttachmentId }),
        ...(v.approvalsEnabled !== undefined && { approvals_enabled: v.approvalsEnabled }),
        ...(v.passwordPolicy && { settings: JSON.stringify({ ...before.settings, passwordPolicy: v.passwordPolicy }) }),
      };
      const after = Object.keys(set).length ? await trx.updateTable("app.tenants").set(set).returning(cols).executeTakeFirstOrThrow() : before;
      const changes = diff(shape(before), shape(after));
      if (Object.keys(changes).length) {
        const action = "approvalsEnabled" in changes ? "tenant.approvalsToggle" : "tenant.update";
        await audit(trx, auth, { action, object: "tenant", recordId: auth.tenantId, changes }, c.var.requestId);
      }
      return after;
    });
    return c.json(shape(t), 200);
  });
}
