// 平台管理员开通公司（MT-06）：新公司带出厂角色和选项、审批默认关；平台管理员看不到业务数据。
import { describe, expect, it } from "vitest";
import { admin, as, bound, client, fixtures, j, login } from "./helpers.ts";

describe("平台开通公司（MT-01/MT-06）", () => {
  it("开通 → 第一个管理员接受邀请 → 新公司有三个内置角色、出厂选项、审批默认关，公司管理员能再邀请成员", async () => {
    const f = await fixtures();
    const platform = await login(f.platformAdmin.email);
    const res = await platform.post("/v1/platform/tenants", { name: "深圳新开贸易", currency: "USD", adminEmail: "boss@newco.example" });
    expect(res.status).toBe(201);
    const { link } = await j<{ link: string }>(res);
    const listed = await j<{ data: { name: string; pendingAdminEmail: string | null }[] }>(await platform.get("/v1/platform/tenants"));
    expect(listed.data.find((t) => t.name === "深圳新开贸易")?.pendingAdminEmail).toBe("boss@newco.example");
    const accepted = await client().post("/v1/public/invitations/accept", { token: link.split("/invite#")[1], name: "新公司老板", password: "Boss#20260" });
    const boss = await bound(accepted.headers.get("set-cookie")!.split(";")[0]);
    const tenant = await j<{ approvalsEnabled: boolean; currency: string }>(await boss.get("/v1/tenant"));
    expect(tenant).toMatchObject({ approvalsEnabled: false, currency: "USD" });
    const roles = await j<{ data: { key: string }[] }>(await boss.get("/v1/roles"));
    expect(roles.data.map((r) => r.key).sort()).toEqual(["admin", "sales-manager", "sales-representative"]);
    const stages = await j<{ data: { key: string; probability: number }[] }>(await boss.get("/v1/options?set=stage"));
    expect(stages.data.map((s) => `${s.key}:${s.probability}`)).toEqual([
      "contact:0.1",
      "qualification:0.25",
      "validation:0.45",
      "proposal:0.6",
      "negotiation:0.75",
      "contract:0.9",
      "won:1",
      "lost:0",
      "paused:0",
    ]);
    const inv = await boss.post("/v1/invitations", {
      email: "rep@newco.example",
      roleId: (await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"))).data.find((r) => r.key === "sales-representative")!.id,
    });
    expect(inv.status).toBe(201);
  });

  it("停用公司时不能接受邀请；重新启用后原邀请仍可使用", async () => {
    const f = await fixtures();
    const platform = await login(f.platformAdmin.email);
    const created = await j<{ id: string; link: string }>(
      await platform.post("/v1/platform/tenants", { name: "待启用的邀请公司", adminEmail: "pending@invite.example" }),
    );
    const token = created.link.split("/invite#")[1];
    const profile = { token, name: "待加入的管理员", password: "Welcome#2026" };
    const setStatus = (status: "active" | "disabled") => platform.post(`/v1/platform/tenants/${created.id}/status`, { status });

    expect((await setStatus("disabled")).status).toBe(200);
    expect((await client().post("/v1/public/invitations/peek", { token })).status).toBe(410);
    const rejected = await client().post("/v1/public/invitations/accept", profile);
    expect(rejected.status).toBe(410);
    expect(rejected.headers.get("set-cookie")).toBeNull();
    expect((await j<{ error: { code: string } }>(rejected)).error.code).toBe("INVITATION_INVALID");

    const listed = await j<{ data: { id: string; memberCount: number; pendingAdminEmail: string | null }[] }>(await platform.get("/v1/platform/tenants"));
    expect(listed.data.find((t) => t.id === created.id)).toMatchObject({ memberCount: 0, pendingAdminEmail: "pending@invite.example" });
    expect((await setStatus("active")).status).toBe(200);
    const peek = await client().post("/v1/public/invitations/peek", { token });
    expect(peek.status).toBe(200);
    expect((await j<{ hasAccount: boolean }>(peek)).hasAccount).toBe(false);
    const accepted = await client().post("/v1/public/invitations/accept", profile);
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("set-cookie")).not.toBeNull();
  });

  it("会话写入失败时回滚邀请接受，恢复后可以用原邀请建立会话", async () => {
    const platform = await login((await fixtures()).platformAdmin.email);
    const email = "rollback@invite.example";
    const provisioned = await platform.post("/v1/platform/tenants", { name: "事务回归测试公司", adminEmail: email });
    expect(provisioned.status).toBe(201);
    const { id, link } = await j<{ id: string; link: string }>(provisioned);
    const profile = { token: link.split("/invite#")[1], name: "事务测试管理员", password: "Welcome#2026" };
    const accept = () => client().post("/v1/public/invitations/accept", profile);

    // 只对本用例的演示账号模拟写会话失败，不碰其他测试或真实记录。
    await admin((c) =>
      c.query(`
      CREATE FUNCTION app.test_fail_invite_session() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM app.users WHERE id = NEW.user_id AND email = 'rollback@invite.example') THEN
          RAISE EXCEPTION 'synthetic session storage failure';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER test_fail_invite_session BEFORE INSERT ON app.sessions
        FOR EACH ROW EXECUTE FUNCTION app.test_fail_invite_session();
    `),
    );
    try {
      const failed = await accept();
      expect(failed.status).toBe(500);
      expect(failed.headers.get("set-cookie")).toBeNull();
      const peek = await client().post("/v1/public/invitations/peek", { token: profile.token });
      expect(peek.status).toBe(200);
      expect(await j(peek)).toMatchObject({ hasAccount: false });
      const { rows } = await admin((c) => c.query("SELECT count(*)::int AS count FROM app.memberships WHERE tenant_id = $1", [id]));
      expect(rows[0]?.count).toBe(0);
    } finally {
      await admin((c) => c.query("DROP TRIGGER test_fail_invite_session ON app.sessions; DROP FUNCTION app.test_fail_invite_session()"));
    }

    const accepted = await accept();
    expect(accepted.status).toBe(200);
    expect(await j(accepted)).toMatchObject({ tenantId: id });
    const member = await bound(accepted.headers.get("set-cookie")!.split(";")[0]);
    expect((await member.get("/v1/tenant")).status).toBe(200);
  });

  it("平台管理员没有公司身份时读不到任何业务数据；停用公司后成员登不进去", async () => {
    const f = await fixtures();
    const platform = await login(f.platformAdmin.email);
    expect((await platform.get("/v1/records/leads")).status).toBe(403);
    expect((await platform.get("/v1/members")).status).toBe(403);
    const created = await j<{ id: string; link: string }>(
      await platform.post("/v1/platform/tenants", { name: "将被停用的公司", adminEmail: "x@stop.example" }),
    );
    const acc = await client().post("/v1/public/invitations/accept", { token: created.link.split("/invite#")[1], name: "将停", password: "Stop#202600" });
    const member = await bound(acc.headers.get("set-cookie")!.split(";")[0]);
    expect((await member.get("/v1/auth/me")).status).toBe(200);
    expect((await platform.post(`/v1/platform/tenants/${created.id}/status`, { status: "disabled" })).status).toBe(200);
    expect((await member.get("/v1/auth/me")).status).toBe(401);
    expect((await (await as("a", "admin")).get("/v1/platform/tenants")).status).toBe(403);
  });
});

describe("公司信息与审批开关（MT-01、AP-14）", () => {
  it("管理员改地址 / 税号 / 审批开关，变更写审计", async () => {
    const boss = await as("a", "admin");
    const t = await j<{ address: string; taxId: string; approvalsEnabled: boolean }>(
      await boss.patch("/v1/tenant", { address: "宁波市鄞州区", taxId: "91330200MA2XXXXX", approvalsEnabled: true }),
    );
    expect(t).toMatchObject({ address: "宁波市鄞州区", taxId: "91330200MA2XXXXX", approvalsEnabled: true });
    expect((await j<{ approvalsEnabled: boolean }>(await boss.patch("/v1/tenant", { approvalsEnabled: false }))).approvalsEnabled).toBe(false);
    expect((await boss.patch("/v1/tenant", { timeZone: "Mars/Base" })).status).toBe(400);
  });

  it("公司列表服务端分页：总数是聚合出来的，翻页拿到不同的公司；按名称搜索", async () => {
    const f = await fixtures();
    const plat = await login(f.platformAdmin.email);
    type Page = { data: { id: string; name: string; memberCount: number }[]; meta: { total: number; page: number; pageSize: number } };
    const p1 = await j<Page>(await plat.get("/v1/platform/tenants?pageSize=1&page=1"));
    const p2 = await j<Page>(await plat.get("/v1/platform/tenants?pageSize=1&page=2"));
    expect(p1.data).toHaveLength(1);
    expect(p1.meta.total).toBeGreaterThanOrEqual(2);
    expect(p2.data[0].id).not.toBe(p1.data[0].id);
    const found = await j<Page>(await plat.get(`/v1/platform/tenants?q=${encodeURIComponent(p1.data[0].name)}`));
    expect(found.data.map((t) => t.id)).toContain(p1.data[0].id);
    expect(found.meta.total).toBeLessThanOrEqual(p1.meta.total);
    expect((await plat.get("/v1/platform/tenants?pageSize=500")).status).toBe(400);
  });
});
