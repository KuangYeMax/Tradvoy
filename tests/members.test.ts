// 用户管理与邀请（P-01–P-04、A-03、A-08）。
import { describe, expect, it } from "vitest";
import { bound, admin, as, client, fixtures, j, login } from "./helpers.ts";

const tokenOf = (link: string) => link.split("/invite#")[1];

describe("邀请加入（A-03）", () => {
  it("邀请 → 查看 → 新账号设姓名密码接受 → 已登录进该公司；链接一次有效", async () => {
    const boss = await as("a", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const repRole = roles.data.find((r) => r.key === "sales-representative")!;
    const inv = await j<{ link: string; invitation: { id: string } }>(
      await boss.post("/v1/invitations", { email: "new.hire@example.com", roleId: repRole.id }),
    );
    const token = tokenOf(inv.link);
    const peek = await j<{ tenantName: string; hasAccount: boolean }>(await client().post("/v1/public/invitations/peek", { token: token }));
    expect(peek).toMatchObject({ tenantName: "宁波远航贸易有限公司", hasAccount: false });
    const res = await client().post("/v1/public/invitations/accept", { token: token, name: "新同事", password: "Welcome#2026" });
    expect(res.status).toBe(200);
    const me = await j<{ role: { key: string } }>(await client(res.headers.get("set-cookie")!.split(";")[0]).get("/v1/auth/me"));
    expect(me.role.key).toBe("sales-representative");
    expect((await client().post("/v1/public/invitations/accept", { token: token, name: "x", password: "Welcome#2026" })).status).toBe(410);
    expect((await boss.post("/v1/invitations", { email: "new.hire@example.com", roleId: repRole.id })).status).toBe(409);
  });

  it("重发让旧链接作废；撤销后失效；超过 7 天失效", async () => {
    const boss = await as("a", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const roleId = roles.data.find((r) => r.key === "sales-manager")!.id;
    const first = await j<{ link: string; invitation: { id: string } }>(await boss.post("/v1/invitations", { email: "resend@example.com", roleId }));
    const second = await j<{ link: string; invitation: { id: string } }>(await boss.post(`/v1/invitations/${first.invitation.id}/resend`));
    expect((await client().post("/v1/public/invitations/peek", { token: tokenOf(first.link) })).status).toBe(410);
    expect((await client().post("/v1/public/invitations/peek", { token: tokenOf(second.link) })).status).toBe(200);
    expect((await boss.post(`/v1/invitations/${second.invitation.id}/revoke`)).status).toBe(200);
    expect((await client().post("/v1/public/invitations/peek", { token: tokenOf(second.link) })).status).toBe(410);
    const third = await j<{ link: string; invitation: { id: string } }>(await boss.post("/v1/invitations", { email: "late@example.com", roleId }));
    await admin((c) => c.query("UPDATE app.invitations SET expires_at = now() - interval '1 second' WHERE id = $1", [third.invitation.id]));
    expect((await client().post("/v1/public/invitations/peek", { token: tokenOf(third.link) })).status).toBe(410);
  });

  it("已是别家公司成员的人也能被邀请，但须先登录本人账号再接受", async () => {
    const f = await fixtures();
    const bossA = await as("a", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await bossA.get("/v1/roles"));
    const inv = await j<{ link: string }>(
      await bossA.post("/v1/invitations", {
        email: f.tenants.b.users["sales-manager"].email,
        roleId: roles.data.find((r) => r.key === "sales-representative")!.id,
      }),
    );
    const anon = await client().post("/v1/public/invitations/accept", { token: tokenOf(inv.link) });
    expect((await j<{ error: { code: string } }>(anon)).error.code).toBe("INVITATION_LOGIN_FIRST");
    const bMgr = await login(f.tenants.b.users["sales-manager"].email);
    expect((await bMgr.post("/v1/public/invitations/accept", { token: tokenOf(inv.link) })).status).toBe(200);
    const me = await j<{ tenants: { id: string; roleKey: string }[]; tenant: { id: string } }>(await bMgr.get("/v1/auth/me"));
    expect(me.tenants.map((t) => t.roleKey).sort()).toEqual(["sales-manager", "sales-representative"]);
    expect(me.tenant.id).toBe(f.tenants.a.id);
    const back = await j<{ tenant: { id: string }; role: { key: string } }>(await bMgr.post("/v1/auth/switch-tenant", { tenantId: f.tenants.b.id }));
    expect(back).toMatchObject({ tenant: { id: f.tenants.b.id }, role: { key: "sales-manager" } });
    // 本公司管理员不能替同时属于别家公司的人重置密码
    const reset = await bossA.post(`/v1/members/${f.tenants.b.users["sales-manager"].id}/reset-password`, { newPassword: "Hijack#2026" });
    expect((await j<{ error: { code: string } }>(reset)).error.code).toBe("MEMBER_IN_OTHER_COMPANY");
    // 也不能切换到自己不属于的公司
    const rep = await as("a", "sales-representative");
    expect((await rep.post("/v1/auth/switch-tenant", { tenantId: f.tenants.b.id })).status).toBe(404);
  });
});

describe("成员管理保护（P-04、A-08）", () => {
  it("不能删 / 停用自己；不能降级最后一位管理员；挂着负责人的账号不能删", async () => {
    const f = await fixtures();
    const boss = await as("a", "admin");
    const me = f.tenants.a.users.admin.id;
    expect((await j<{ error: { code: string } }>(await boss.del(`/v1/members/${me}`))).error.code).toBe("CANNOT_REMOVE_SELF");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const demote = await boss.patch(`/v1/members/${me}`, { roleId: roles.data.find((r) => r.key === "sales-manager")!.id });
    expect((await j<{ error: { code: string } }>(demote)).error.code).toBe("LAST_ADMIN");
    const rep = await as("a", "sales-representative");
    await rep.post("/v1/records/leads", { name: "占着负责人", source: "ai" });
    const del = await boss.del(`/v1/members/${f.tenants.a.users["sales-representative"].id}`);
    expect((await j<{ error: { code: string } }>(del)).error.code).toBe("STILL_REFERENCED");
  });

  it("两位管理员并发交接角色仍会保留一位，另一家公司不受影响", async () => {
    const f = await fixtures();
    const platform = await login(f.platformAdmin.email);
    const opened = await platform.post("/v1/platform/tenants", { name: "管理员交接演练", adminEmail: "lead@handover.example" });
    expect(opened.status).toBe(201);
    const { id: tenantId, link } = await j<{ id: string; link: string }>(opened);
    const accepted = await client().post("/v1/public/invitations/accept", {
      token: tokenOf(link),
      name: "交接管理员甲",
      password: "Handover#2026",
    });
    expect(accepted.status).toBe(200);
    const first = await bound(accepted.headers.get("set-cookie")!.split(";")[0]);
    const { user } = await j<{ user: { id: string } }>(await first.get("/v1/auth/me"));
    const roles = (await j<{ data: { id: string; key: string }[] }>(await first.get("/v1/roles"))).data;
    const adminId = roles.find((r) => r.key === "admin")!.id;
    const managerId = roles.find((r) => r.key === "sales-manager")!.id;
    const secondMember = await first.post("/v1/members", {
      name: "交接管理员乙",
      email: "second@handover.example",
      password: "Handover#2026",
      roleId: adminId,
    });
    expect(secondMember.status).toBe(201);
    const { userId: secondId } = await j<{ userId: string }>(secondMember);
    const second = await login("second@handover.example", "Handover#2026");

    const changes = await Promise.all([
      first.patch(`/v1/members/${user.id}`, { roleId: managerId }),
      second.patch(`/v1/members/${secondId}`, { roleId: managerId }),
    ]);
    expect(changes.filter((r) => r.status === 200)).toHaveLength(1);
    const refused = changes.find((r) => r.status !== 200)!;
    expect((await j<{ error: { code: string } }>(refused)).error.code).toBe("LAST_ADMIN");
    const winner = changes[0].status === 200 ? second : first;
    const current = await j<{ data: { userId: string }[] }>(await winner.get(`/v1/members?status=active&roleId=${adminId}`));
    expect(current.data).toEqual([expect.objectContaining({ userId: changes[0].status === 200 ? secondId : user.id })]);
    expect((await j<{ tenant: { id: string } }>(await winner.get("/v1/auth/me"))).tenant.id).toBe(tenantId);

    const other = await as("b", "admin");
    expect((await other.get("/v1/members")).status).toBe(200);
  });

  it("新建成员、列表搜索、重置密码会踢下线", async () => {
    const boss = await as("a", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const created = await j<{ userId: string }>(
      await boss.post("/v1/members", {
        name: "直接建的",
        email: "direct@example.com",
        password: "Direct#2026",
        roleId: roles.data.find((r) => r.key === "sales-representative")!.id,
      }),
    );
    expect((await boss.post("/v1/members", { name: "重复", email: "direct@example.com", password: "Direct#2026", roleId: roles.data[0].id })).status).toBe(409);
    const found = await j<{ data: { email: string }[]; meta: { total: number } }>(await boss.get("/v1/members?q=direct"));
    expect(found.data.map((m) => m.email)).toEqual(["direct@example.com"]);
    const sess = await login("direct@example.com", "Direct#2026");
    expect((await boss.post(`/v1/members/${created.userId}/reset-password`, { newPassword: "Reset#20260" })).status).toBe(200);
    expect((await sess.get("/v1/auth/me")).status).toBe(401);
    await login("direct@example.com", "Reset#20260");
  });

  it("成员候选有上限：limit 截断并标 hasMore，按姓名搜索，已选中的 ids 总会带上", async () => {
    const f = await fixtures();
    const boss = await as("a", "admin");
    type Opts = { data: { id: string; name: string }[]; hasMore: boolean };
    const all = await j<Opts>(await boss.get("/v1/members/options?limit=200"));
    expect(all.data.length).toBeGreaterThanOrEqual(3);
    const one = await j<Opts>(await boss.get("/v1/members/options?limit=1"));
    expect(one.data).toHaveLength(1);
    expect(one.hasMore).toBe(true);
    const last = all.data[all.data.length - 1];
    const withPicked = await j<Opts>(await boss.get(`/v1/members/options?limit=1&ids=${last.id}`));
    expect(withPicked.data.map((m) => m.id)).toContain(last.id);
    const rep = f.tenants.a.users["sales-representative"];
    const hit = await j<Opts>(await boss.get(`/v1/members/options?q=${encodeURIComponent(rep.email)}`));
    expect(hit.data.map((m) => m.id)).toEqual([rep.id]);
    expect((await boss.get("/v1/members/options?limit=500")).status).toBe(400);
  });

  it("成员列表真分页：超过默认一页的成员能翻到，总数是服务端聚合的，按姓名排序", async () => {
    const boss = await as("b", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const repRole = roles.data.find((r) => r.key === "sales-representative")!.id;
    const tag = Date.now().toString(36);
    for (let i = 0; i < 23; i++)
      expect(
        (
          await boss.post("/v1/members", {
            name: `翻页${tag}-${String(i).padStart(2, "0")}`,
            email: `page.${tag}.${i}@example.com`,
            password: "Paging#2026",
            roleId: repRole,
          })
        ).status,
      ).toBe(201);
    type MemberPage = { data: { name: string }[]; meta: { total: number } };
    const p1 = await j<MemberPage>(await boss.get(`/v1/members?q=${tag}&sort=name&pageSize=20`));
    const p2 = await j<MemberPage>(await boss.get(`/v1/members?q=${tag}&sort=name&pageSize=20&page=2`));
    expect(p1.meta.total).toBe(23);
    expect(p1.data).toHaveLength(20);
    expect(p2.data.map((m) => m.name)).toEqual([`翻页${tag}-20`, `翻页${tag}-21`, `翻页${tag}-22`]);
    const desc = await j<MemberPage>(await boss.get(`/v1/members?q=${tag}&sort=-name&pageSize=1`));
    expect(desc.data[0].name).toBe(`翻页${tag}-22`);
    const beyond = await j<MemberPage>(await boss.get(`/v1/members?q=${tag}&page=9`));
    expect(beyond).toMatchObject({ data: [], meta: { total: 23 } });
  });
});
