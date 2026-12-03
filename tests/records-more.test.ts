// 分组计数、批量操作、评论、登录过的设备。
import { describe, expect, it } from "vitest";
import { as, client, fixtures, j, login, ownOnly } from "./helpers.ts";

type Created = { data: { id: string; statusId: string; ownerId: string } };
type Groups = {
  data: { value: string | null; count: number; amounts?: { currency: string | null; amount: string }[] }[];
  labels: { options: Record<string, string>; users: Record<string, string> };
};

describe("分组计数（看板列头、列表分组）", () => {
  it("按状态分组的计数和列表总数一致，选项名一起返回；不能按文本字段分组", async () => {
    const admin = await as("a", "admin");
    await admin.post("/v1/records/leads", { name: "分组测试", source: "exhibition" });
    const g = await j<Groups>(await admin.get("/v1/records/leads/groups?by=statusId"));
    const list = await j<{ meta: { total: number } }>(await admin.get("/v1/records/leads?pageSize=1"));
    expect(g.data.reduce((n, r) => n + r.count, 0)).toBe(list.meta.total);
    for (const r of g.data) if (r.value) expect(g.labels.options[r.value]).toBeTruthy();
    const bySource = await j<Groups>(await admin.get(`/v1/records/leads/groups?by=source&filter=${encodeURIComponent('{"source":"exhibition"}')}`));
    expect(bySource.data.map((r) => r.value)).toEqual(["exhibition"]);
    expect((await admin.get("/v1/records/leads/groups?by=name")).status).toBe(400);
  });

  it("商机分组按币种分别合计，不同币种不相加", async () => {
    const admin = await as("a", "admin");
    const co = await j<Created>(await admin.post("/v1/records/companies", { name: "金额合计公司", source: "website" }));
    await admin.post("/v1/records/opportunities", { name: "合计 1", companyId: co.data.id, source: "website", amount: 100, currency: "USD" });
    await admin.post("/v1/records/opportunities", { name: "合计 2", companyId: co.data.id, source: "website", amount: 250.5, currency: "USD" });
    await admin.post("/v1/records/opportunities", { name: "合计 3", companyId: co.data.id, source: "website", amount: 80, currency: "EUR" });
    const g = await j<Groups>(
      await admin.get(`/v1/records/opportunities/groups?by=stageId&filter=${encodeURIComponent(JSON.stringify({ companyId: co.data.id }))}`),
    );
    expect(g.data).toHaveLength(1);
    expect(g.data[0]).toMatchObject({ count: 3 });
    const by = Object.fromEntries(g.data[0]!.amounts!.map((a) => [a.currency, Number(a.amount)]));
    expect(by).toEqual({ USD: 350.5, EUR: 80 });
  });
});

describe("批量操作", () => {
  it("批量改负责人；整批一个事务，有一条没权限就全部不改", async () => {
    const f = await fixtures();
    const mgr = await as("a", "sales-manager");
    const rep = await as("a", "sales-representative");
    const a = await j<Created>(await mgr.post("/v1/records/leads", { name: "批量 A", source: "website" }));
    const b = await j<Created>(await mgr.post("/v1/records/leads", { name: "批量 B", source: "website" }));
    const repId = f.tenants.a.users["sales-representative"].id;
    const ok = await mgr.post("/v1/records/leads/bulk", { ids: [a.data.id, b.data.id], action: "update", patch: { ownerId: repId } });
    expect(await j(ok)).toEqual({ ok: true, count: 2 });
    const mine = await j<Created>(await rep.post("/v1/records/leads", { name: "业务员自己的", source: "website" }));
    const mixed = await rep.post("/v1/records/leads/bulk", { ids: [mine.data.id, a.data.id], action: "update", patch: { name: "批量改名" } });
    expect(mixed.status).toBe(200); // 两条现在都归业务员
    const forbidden = await rep.post("/v1/records/leads/bulk", { ids: [mine.data.id], action: "delete" });
    expect(forbidden.status).toBe(403);
    expect((await rep.get(`/v1/records/leads/${mine.data.id}`)).status).toBe(200);
    const other = await j<Created>(await mgr.post("/v1/records/leads", { name: "经理留着的", source: "website" }));
    const rollback = await rep.post("/v1/records/leads/bulk", { ids: [mine.data.id, other.data.id], action: "update", patch: { name: "不该改" } });
    expect(rollback.status).toBe(403);
    expect((await j<{ data: { name: string } }>(await rep.get(`/v1/records/leads/${mine.data.id}`))).data.name).toBe("批量改名");
  });

  it("批量删除进回收站；另一家公司的记录当作不存在", async () => {
    const admin = await as("a", "admin");
    const other = await as("b", "admin");
    const x = await j<Created>(await admin.post("/v1/records/companies", { name: "批量删", source: "website" }));
    const y = await j<Created>(await other.post("/v1/records/companies", { name: "别家的", source: "website" }));
    expect((await admin.post("/v1/records/companies/bulk", { ids: [x.data.id, y.data.id], action: "delete" })).status).toBe(404);
    expect((await admin.get(`/v1/records/companies/${x.data.id}`)).status).toBe(200);
    expect((await admin.post("/v1/records/companies/bulk", { ids: [x.data.id], action: "delete" })).status).toBe(200);
    expect((await admin.get(`/v1/records/companies/${x.data.id}`)).status).toBe(404);
    expect((await admin.post("/v1/records/companies/bulk", { ids: [x.data.id], action: "update" })).status).toBe(400);
  });
});

describe("评论", () => {
  it("能看记录就能评论，只能删自己的，进时间线", async () => {
    const admin = await as("a", "admin");
    const rep = await as("a", "sales-representative");
    const lead = await j<Created>(await admin.post("/v1/records/leads", { name: "评论测试", source: "website" }));
    const c1 = await j<{ data: { id: string; authorName: string } }>(await rep.post(`/v1/records/leads/${lead.data.id}/comments`, { body: "客户下周回复" }));
    expect(c1.data.authorName).toBeTruthy();
    const list = await j<{ data: { body: string }[] }>(await admin.get(`/v1/records/leads/${lead.data.id}/comments`));
    expect(list.data.map((x) => x.body)).toEqual(["客户下周回复"]);
    expect((await admin.del(`/v1/records/leads/${lead.data.id}/comments/${c1.data.id}`)).status).toBe(404);
    expect((await rep.del(`/v1/records/leads/${lead.data.id}/comments/${c1.data.id}`)).status).toBe(200);
    const tl = await j<{ data: { action: string }[] }>(await admin.get(`/v1/records/leads/${lead.data.id}/timeline`));
    expect(tl.data.map((x) => x.action)).toEqual(expect.arrayContaining(["comment.create", "comment.delete"]));
    const other = await as("b", "admin");
    expect((await other.post(`/v1/records/leads/${lead.data.id}/comments`, { body: "越界" })).status).toBe(404);
  });
  it("本人评论也必须能看到当前主记录才能删除", async () => {
    const admin = await as("a", "admin");
    const otherCompany = await as("b", "admin");
    const f = await fixtures();
    const { who, id } = await ownOnly(admin);
    const lead = await j<Created>(await who.post("/v1/records/leads", { name: "评论归属测试", source: "website" }));
    const path = `/v1/records/leads/${lead.data.id}`;
    const comment = await j<{ data: { id: string } }>(await who.post(`${path}/comments`, { body: "客户偏好" }));
    const commentPath = `${path}/comments/${comment.data.id}`;

    expect((await admin.patch(path, { ownerId: f.tenants.a.users.admin.id })).status).toBe(200);
    expect((await who.get(path)).status).toBe(404);
    expect((await who.del(commentPath)).status).toBe(404);
    expect((await otherCompany.del(commentPath)).status).toBe(404);
    const visible = await j<{ data: { id: string }[] }>(await admin.get(`${path}/comments`));
    expect(visible.data.map((c) => c.id)).toEqual([comment.data.id]);
    const timeline = await j<{ data: { action: string }[] }>(await admin.get(`${path}/timeline`));
    expect(timeline.data.map((item) => item.action)).not.toContain("comment.delete");

    expect((await admin.patch(path, { ownerId: id })).status).toBe(200);
    expect((await who.del(commentPath)).status).toBe(200);
  });
});

describe("登录过的设备（A-06）", () => {
  it("记录浏览器，当前设备排第一；可退出其他设备，不能退出别人的", async () => {
    const f = await fixtures();
    const email = f.tenants.a.users["sales-manager"].email;
    const phone = await client("", { "user-agent": "Mozilla/5.0 (iPhone) Safari" }).post("/v1/auth/login", { identifier: email, password: "Tradvoy#2026" });
    const phoneCookie = phone.headers.get("set-cookie")!.split(";")[0]!;
    const desk = await login(email);
    const list = await j<{ data: { id: string; userAgent: string | null; current: boolean }[] }>(await desk.get("/v1/me/sessions"));
    expect(list.data[0]!.current).toBe(true);
    const ph = list.data.find((s) => s.userAgent?.includes("iPhone"));
    expect(ph).toBeTruthy();
    const stranger = await as("a", "sales-representative");
    expect((await stranger.del(`/v1/me/sessions/${ph!.id}`)).status).toBe(404);
    expect((await desk.del(`/v1/me/sessions/${ph!.id}`)).status).toBe(200);
    expect((await client(phoneCookie).get("/v1/auth/me")).status).toBe(401);
  });

  it("退出其他设备：其他会话失效、当前会话仍可用；API 密钥不能管理设备", async () => {
    // 用一个专门的新成员，免得退掉其他测试共用账号的会话
    const boss = await as("a", "admin");
    const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const email = `devices.${Date.now()}@example.com`;
    await boss.post("/v1/members", { name: "设备测试", email, password: "Dev#202600", roleId: roles.data.find((r) => r.key === "sales-representative")!.id });
    const other1 = await login(email, "Dev#202600");
    const other2 = await login(email, "Dev#202600");
    const desk = await login(email, "Dev#202600");
    const r = await j<{ revoked: number }>(await desk.post("/v1/me/sessions/revoke-others"));
    expect(r.revoked).toBe(2);
    expect((await other1.get("/v1/auth/me")).status).toBe(401);
    expect((await other2.get("/v1/auth/me")).status).toBe(401);
    expect((await desk.get("/v1/auth/me")).status).toBe(200);
    const listed = await j<{ data: { id: string; current: boolean }[] }>(await desk.get("/v1/me/sessions"));
    expect(listed.data.map((s) => s.current)).toEqual([true]);

    const key = await j<{ token: string }>(await desk.post("/v1/me/api-keys", { name: "脚本" }));
    const bearer = client("", { authorization: `Bearer ${key.token}` });
    expect((await bearer.get("/v1/me/sessions")).status).toBe(403);
    expect((await bearer.post("/v1/me/sessions/revoke-others")).status).toBe(403);
    expect((await bearer.del(`/v1/me/sessions/${listed.data[0]!.id}`)).status).toBe(403);
    expect((await desk.get("/v1/auth/me")).status).toBe(200);
  });
});
