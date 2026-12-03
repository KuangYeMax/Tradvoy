// 特权函数（SECURITY DEFINER）的授权回归（PR #2 审查 1、2）：缺身份 / 缺公司默认拒绝；管理员撤会话只限本公司。
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { config } from "../server/config.ts";
import { appPool } from "../server/db/pool.ts";
import { admin, fixtures } from "./helpers.ts";

const pool = appPool(config.pg.testDatabase, 2);
afterAll(() => pool.end());

/** 以应用账号在事务里执行，可以不设身份 / 公司。 */
async function asApp<T>(
  tenant: string | null,
  user: string | null,
  fn: (q: (s: string, p?: unknown[]) => Promise<unknown>) => Promise<T>,
  fixedSnapshot = false,
): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query(fixedSnapshot ? "BEGIN ISOLATION LEVEL REPEATABLE READ" : "BEGIN");
    await c.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenant ?? "", user ?? ""]);
    const r = await fn((s, p) => c.query(s, p as unknown[]));
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
const live = (user: string) =>
  admin(async (c) =>
    (await c.query("SELECT tenant_id FROM app.sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY tenant_id", [user])).rows.map((r) => r.tenant_id),
  );
const hashOf = (user: string) => admin(async (c) => (await c.query("SELECT password_hash FROM app.users WHERE id = $1", [user])).rows[0].password_hash);

/** 一个同时属于 A、B 两家公司的人，在两家各有一个会话。 */
async function twoCompanyUser(): Promise<string> {
  const f = await fixtures();
  return admin(async (c) => {
    const email = `both.${randomUUID().slice(0, 8)}@example.com`;
    const u = (await c.query("INSERT INTO app.users (email, name, password_hash) VALUES ($1, '两家都在', 'x') RETURNING id", [email])).rows[0].id;
    for (const t of [f.tenants.a.id, f.tenants.b.id]) {
      await c.query(
        "INSERT INTO app.memberships (tenant_id, user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND key = 'sales-representative'",
        [t, u],
      );
      await c.query("INSERT INTO app.sessions (token_hash, user_id, tenant_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')", [
        randomUUID(),
        u,
        t,
      ]);
    }
    return u;
  });
}

describe("特权函数默认拒绝", () => {
  it("没有调用人：改不了任何人的密码，撤不了任何会话", async () => {
    const f = await fixtures();
    const victim = await twoCompanyUser();
    const before = await hashOf(victim);
    for (const tenant of [null, f.tenants.a.id]) {
      await expect(asApp(tenant, null, (q) => q("SELECT app.auth_set_password($1, 'pwned')", [victim]))).rejects.toThrow(/FORBIDDEN/);
      await expect(asApp(tenant, null, (q) => q("SELECT app.sessions_revoke_member($1)", [victim]))).rejects.toThrow(/FORBIDDEN/);
      await expect(asApp(tenant, null, (q) => q("SELECT app.sessions_revoke_self()"))).rejects.toThrow(/FORBIDDEN/);
    }
    expect(await hashOf(victim)).toBe(before);
    expect(await live(victim)).toHaveLength(2);
  });

  it("有调用人但没有公司上下文：管理员分支不成立", async () => {
    const f = await fixtures();
    const victim = await twoCompanyUser();
    const boss = f.tenants.a.users.admin.id;
    await expect(asApp(null, boss, (q) => q("SELECT app.auth_set_password($1, 'pwned')", [victim]))).rejects.toThrow(/FORBIDDEN/);
    await expect(asApp(null, boss, (q) => q("SELECT app.sessions_revoke_member($1)", [victim]))).rejects.toThrow(/FORBIDDEN/);
    expect(await live(victim)).toHaveLength(2);
  });

  it("应用账号不能直接调内部辅助函数", async () => {
    const f = await fixtures();
    await expect(asApp(null, null, (q) => q("SELECT app.is_admin($1, $2)", [f.tenants.b.id, f.tenants.b.users.admin.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp(null, null, (q) => q("SELECT app.require_platform_admin()"))).rejects.toThrow(/permission denied/);
  });
});

describe("管理员撤会话只限本公司", () => {
  it("A 公司管理员撤销两家都在的成员：只撤 A 的会话，B 的登录不受影响", async () => {
    const f = await fixtures();
    const u = await twoCompanyUser();
    const n = await asApp(f.tenants.a.id, f.tenants.a.users.admin.id, (q) => q("SELECT app.sessions_revoke_member($1) AS n", [u]));
    expect((n as { rows: { n: number }[] }).rows[0].n).toBe(1);
    expect(await live(u)).toEqual([f.tenants.b.id]);
    // 也不能替他改密码（账号是全平台共用的）。
    const before = await hashOf(u);
    await expect(asApp(f.tenants.a.id, f.tenants.a.users.admin.id, (q) => q("SELECT app.auth_set_password($1, 'another')", [u]))).rejects.toThrow(
      /MEMBER_IN_OTHER_COMPANY/,
    );
    expect(await hashOf(u)).toBe(before);
  });

  it("非管理员撤不了别人的；本人全局登出撤自己所有公司的", async () => {
    const f = await fixtures();
    const u = await twoCompanyUser();
    await expect(asApp(f.tenants.a.id, f.tenants.a.users["sales-manager"].id, (q) => q("SELECT app.sessions_revoke_member($1)", [u]))).rejects.toThrow(
      /FORBIDDEN/,
    );
    await asApp(f.tenants.a.id, u, (q) => q("SELECT app.sessions_revoke_self()"));
    expect(await live(u)).toEqual([]);
  });
});

it("平台账号即使属于本公司，也只有本人能修改自己的密码摘要", async () => {
  const {
    tenants: { a },
  } = await fixtures();
  const platform = await admin(async (c) => {
    const result = await c.query<{ id: string }>(
      "INSERT INTO app.users (email, name, password_hash, is_platform_admin) VALUES ($1, '平台权限夹具', 'original', true) RETURNING id",
      [`platform-check-${randomUUID()}@example.test`],
    );
    const id = result.rows[0]!.id;
    await c.query(
      "INSERT INTO app.memberships (tenant_id, user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND key = 'sales-representative'",
      [a.id, id],
    );
    return id;
  });
  const statement = "SELECT app.auth_set_password($1, $2)";
  await expect(asApp(a.id, a.users.admin.id, (q) => q(statement, [platform, "other"]))).rejects.toThrow(/FORBIDDEN/);
  expect(await hashOf(platform)).toBe("original");
  await asApp(a.id, platform, (q) => q(statement, [platform, "self"]));
  expect(await hashOf(platform)).toBe("self");
});

it("固定快照下拒绝代重置，避免从旧快照判断跨公司权限", async () => {
  const {
    tenants: { a },
  } = await fixtures();
  const target = a.users["sales-representative"].id;
  const before = await hashOf(target);
  await expect(asApp(a.id, a.users.admin.id, (q) => q("SELECT app.auth_set_password($1, $2)", [target, "stub"]), true)).rejects.toThrow(/FORBIDDEN/);
  expect(await hashOf(target)).toBe(before);
});
