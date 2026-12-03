// 切公司时界面、缓存、接口绑定同一家公司（PR #3 审查 1）：请求带 X-Tenant-Id（界面所示公司），和会话当前公司不一致就拒绝。
// 模拟两个标签页共用一个 Cookie：标签页 1 切到 B 后，停在 A 的标签页 2 的读和写都被拒，数据不会落到 B。
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../server/http/secrets.ts";
import { admin, client, fixtures, j, login } from "./helpers.ts";

async function twoCompanyLogin() {
  const f = await fixtures();
  const email = `tabs.${randomUUID().slice(0, 8)}@example.com`;
  const hash = await hashPassword("Tabs#20260");
  await admin(async (c) => {
    const u = (await c.query("INSERT INTO app.users (email, name, password_hash) VALUES ($1, '两个标签页', $2) RETURNING id", [email, hash])).rows[0].id;
    for (const t of [f.tenants.a.id, f.tenants.b.id])
      await c.query(
        "INSERT INTO app.memberships (tenant_id, user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND key = 'sales-manager'",
        [t, u],
      );
  });
  return { f, email, session: await login(email, "Tabs#20260") };
}

describe("请求绑定界面所示的公司", () => {
  it("别的标签页切到 B 后，带着 A 的请求读写都被拒（409 TENANT_MISMATCH），B 里不会多出数据", async () => {
    const { f, session } = await twoCompanyLogin();
    const me = await j<{ tenant: { id: string } }>(await session.get("/v1/auth/me"));
    const start = me.tenant.id;
    const other = start === f.tenants.a.id ? f.tenants.b.id : f.tenants.a.id;
    const tab2 = client(session.cookie, { "x-tenant-id": start });
    expect((await tab2.get("/v1/records/leads?pageSize=1")).status).toBe(200);

    // 标签页 1 切公司（/v1/auth/* 不带 X-Tenant-Id）
    expect((await session.post("/v1/auth/switch-tenant", { tenantId: other })).status).toBe(200);
    const name = `落错公司-${randomUUID().slice(0, 6)}`;
    const read = await tab2.get("/v1/records/leads?pageSize=1");
    expect(read.status).toBe(409);
    expect((await j<{ error: { code: string } }>(read)).error.code).toBe("TENANT_MISMATCH");
    expect((await tab2.post("/v1/records/leads", { name, source: "exhibition" })).status).toBe(409);
    // 记录页的其他入口同样按绑定公司拒：分组计数、关联候选、批量、评论
    expect((await tab2.get("/v1/records/leads/groups?by=statusId")).status).toBe(409);
    expect((await tab2.get("/v1/records/companies?pageSize=50&sort=name&q=a")).status).toBe(409);
    expect((await tab2.post("/v1/records/leads/bulk", { ids: [randomUUID()], action: "delete" })).status).toBe(409);
    expect((await tab2.get(`/v1/records/leads/${randomUUID()}/comments`)).status).toBe(409);

    // 按新公司绑定的标签页正常；B 里没有那条线索
    const tab1 = client(session.cookie, { "x-tenant-id": other });
    const found = await j<{ meta: { total: number } }>(await tab1.get(`/v1/records/leads?q=${encodeURIComponent(name)}`));
    expect(found.meta.total).toBe(0);
    // 取身份不受绑定影响（旧标签页靠它恢复）
    expect((await client(session.cookie, { "x-tenant-id": start }).get("/v1/auth/me")).status).toBe(200);
  });

  it("切换进行中发出的请求：先到的按旧公司成功，切换完成后到的被拒，不会混用", async () => {
    const { f, session } = await twoCompanyLogin();
    const start = (await j<{ tenant: { id: string } }>(await session.get("/v1/auth/me"))).tenant.id;
    const other = start === f.tenants.a.id ? f.tenants.b.id : f.tenants.a.id;
    const tab = client(session.cookie, { "x-tenant-id": start });
    const [before, sw] = await Promise.all([tab.get("/v1/records/companies?pageSize=1"), session.post("/v1/auth/switch-tenant", { tenantId: other })]);
    expect([200, 409]).toContain(before.status);
    expect(sw.status).toBe(200);
    expect((await tab.get("/v1/records/companies?pageSize=1")).status).toBe(409);
  });

  it("网页会话不带 X-Tenant-Id 调公司业务接口一律拒绝（TENANT_UNBOUND）；取身份、个人 API 密钥不受影响", async () => {
    const { session } = await twoCompanyLogin();
    const unbound = client(session.cookie);
    const r = await unbound.get("/v1/records/companies?pageSize=1");
    expect(r.status).toBe(409);
    expect((await j<{ error: { code: string } }>(r)).error.code).toBe("TENANT_UNBOUND");
    expect((await unbound.patch("/v1/tenant", { name: "不该改到" })).status).toBe(409);
    expect((await unbound.get("/v1/auth/me")).status).toBe(200);
    const key = await j<{ token: string }>(await session.post("/v1/me/api-keys", { name: "脚本" }));
    expect((await client("", { authorization: `Bearer ${key.token}` }).get("/v1/records/companies?pageSize=1")).status).toBe(200);
  });

  it("改密码属于公司业务入口（用公司的密码策略）：绑定正确才行，缺绑定 TENANT_UNBOUND，绑定过期 TENANT_MISMATCH", async () => {
    const { f, email, session } = await twoCompanyLogin();
    const start = (await j<{ tenant: { id: string } }>(await session.get("/v1/auth/me"))).tenant.id;
    const other = start === f.tenants.a.id ? f.tenants.b.id : f.tenants.a.id;
    const code = async (r: Response) => (await j<{ error?: { code: string } }>(r)).error?.code;
    const body = { currentPassword: "Tabs#20260", newPassword: "Tabs#20261" };
    // 缺绑定
    const unbound = await client(session.cookie).post("/v1/auth/password", body);
    expect([unbound.status, await code(unbound)]).toEqual([409, "TENANT_UNBOUND"]);
    // 绑定过期：别的标签页切到另一家公司后，旧标签页带着旧公司改密码
    const stale = client(session.cookie, { "x-tenant-id": start });
    expect((await session.post("/v1/auth/switch-tenant", { tenantId: other })).status).toBe(200);
    const r = await stale.post("/v1/auth/password", body);
    expect([r.status, await code(r)]).toEqual([409, "TENANT_MISMATCH"]);
    // 绑定正确：成功，且密码真的改了
    const ok = await client(session.cookie, { "x-tenant-id": other }).post("/v1/auth/password", body);
    expect(ok.status).toBe(200);
    expect((await login(email, "Tabs#20261")).cookie).toBeTruthy();
  });
});
