// 「我」的完整信息：用户、当前公司、角色、权限、我加入的公司（顶栏切换公司用，MT-05）。
import { sql, type Kysely } from "kysely";
import { z } from "../../http/openapi.ts";
import type { Auth } from "../../http/env.ts";
import { asUser, inTenant } from "../../db/tx.ts";
import type { DB } from "../../db/schema.ts";

export const MeSchema = z
  .object({
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      username: z.string().nullable(),
      locale: z.string().nullable(),
      appearance: z.record(z.string(), z.unknown()),
      isPlatformAdmin: z.boolean(),
    }),
    tenant: z
      .object({
        id: z.string(),
        no: z.number(),
        name: z.string(),
        defaultLocale: z.string(),
        timeZone: z.string(),
        currency: z.string(),
        approvalsEnabled: z.boolean(),
      })
      .nullable(),
    role: z.object({ id: z.string(), key: z.string(), name: z.string() }).nullable(),
    permissions: z.record(z.string(), z.unknown()),
    tenants: z.array(z.object({ id: z.string(), no: z.number(), name: z.string(), roleKey: z.string(), roleName: z.string() })),
  })
  .openapi("Me");
export type Me = z.infer<typeof MeSchema>;

export async function loadMe(db: Kysely<DB>, auth: Auth): Promise<Me> {
  const load = async (trx: Parameters<Parameters<typeof asUser>[2]>[0]) => {
    const user = await trx
      .selectFrom("app.users")
      .select(["id", "name", "email", "username", "locale", "appearance", "is_platform_admin"])
      .where("id", "=", auth.userId)
      .executeTakeFirstOrThrow();
    const tenants = (
      await sql<{ tenant_id: string; no: number; name: string; role_key: string; role_name: string }>`SELECT * FROM app.my_tenants()`.execute(trx)
    ).rows;
    const tenant = auth.tenantId
      ? await trx.selectFrom("app.tenants").select(["id", "no", "name", "default_locale", "time_zone", "currency", "approvals_enabled"]).executeTakeFirst()
      : undefined;
    const role = auth.roleId ? await trx.selectFrom("app.roles").select(["id", "key", "name"]).where("id", "=", auth.roleId).executeTakeFirst() : undefined;
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        username: user.username,
        locale: user.locale,
        appearance: user.appearance,
        isPlatformAdmin: user.is_platform_admin,
      },
      tenant: tenant
        ? {
            id: tenant.id,
            no: tenant.no,
            name: tenant.name,
            defaultLocale: tenant.default_locale,
            timeZone: tenant.time_zone,
            currency: tenant.currency,
            approvalsEnabled: tenant.approvals_enabled,
          }
        : null,
      role: role ?? null,
      permissions: auth.permissions,
      tenants: tenants.map((t) => ({ id: t.tenant_id, no: t.no, name: t.name, roleKey: t.role_key, roleName: t.role_name })),
    };
  };
  return auth.tenantId ? inTenant(db, auth, load) : asUser(db, auth.userId, load);
}
