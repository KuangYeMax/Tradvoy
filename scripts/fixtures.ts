// 演示 / 测试用的基础数据：平台管理员 + 2 家公司，各 3 个账号（管理员 / 销售经理 / 销售人员），数据范围照对方默认。
// 以超级用户直接写库（只在开发和测试库用）。可重复执行。
import type pg from "pg";
import { hashPassword } from "../server/http/secrets.ts";

export const DEMO_PASSWORD = "Tradvoy#2026";
export const fixtureTenants = [
  { key: "a", name: "宁波远航贸易有限公司", currency: "USD" },
  { key: "b", name: "义乌星河进出口有限公司", currency: "CNY" },
] as const;
const people = [
  { role: "admin", name: "管理员" },
  { role: "sales-manager", name: "销售经理" },
  { role: "sales-representative", name: "销售" },
] as const;

export type Fixture = {
  platformAdmin: { id: string; email: string };
  tenants: Record<"a" | "b", { id: string; users: Record<(typeof people)[number]["role"], { id: string; email: string }> }>;
};

export async function ensureFixtures(c: pg.ClientBase): Promise<Fixture> {
  const hash = await hashPassword(DEMO_PASSWORD);
  const user = async (email: string, name: string, username: string | null, platform = false) =>
    (
      await c.query(
        `INSERT INTO app.users (email, username, name, password_hash, is_platform_admin) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [email, username, name, hash, platform],
      )
    ).rows[0].id as string;
  const out = {
    platformAdmin: { id: await user("platform@tradvoy.local", "平台管理员", "platform", true), email: "platform@tradvoy.local" },
    tenants: {},
  } as Fixture;
  for (const t of fixtureTenants) {
    let tenantId = (await c.query("SELECT id FROM app.tenants WHERE name = $1", [t.name])).rows[0]?.id as string | undefined;
    if (!tenantId) {
      tenantId = (await c.query("INSERT INTO app.tenants (name, currency) VALUES ($1, $2) RETURNING id", [t.name, t.currency])).rows[0].id as string;
      await c.query("SELECT app.seed_tenant_defaults($1)", [tenantId]);
    }
    const users = {} as Fixture["tenants"]["a"]["users"];
    for (const p of people) {
      const email = `${p.role.split("-").pop()}.${t.key}@tradvoy.local`;
      const id = await user(email, `${p.name}${t.key.toUpperCase()}`, `${p.role.split("-").pop()}_${t.key}`);
      await c.query(
        `INSERT INTO app.memberships (tenant_id, user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND key = $3
         ON CONFLICT DO NOTHING`,
        [tenantId, id, p.role],
      );
      users[p.role] = { id, email };
    }
    out.tenants[t.key] = { id: tenantId, users };
  }
  return out;
}
