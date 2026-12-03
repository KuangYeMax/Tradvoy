// 角色默认数据范围照 NocoCRM：销售人员看全部、只能改自己负责的、不能删业务记录、不能把记录分给别人；销售经理改全部、只能删自己建的。
import { describe, expect, it } from "vitest";
import { as, fixtures, j } from "./helpers.ts";

type Created = { data: { id: string; ownerId: string } };

describe("权限在服务端生效（P-05/P-08/P-09/P-12）", () => {
  it("销售人员：能看团队记录，只能改自己负责的，不能删，不能指派给别人", async () => {
    const f = await fixtures();
    const mgr = await as("a", "sales-manager");
    const rep = await as("a", "sales-representative");
    const others = await j<Created>(await mgr.post("/v1/records/leads", { name: "经理的线索", source: "website" }));
    const mine = await j<Created>(await rep.post("/v1/records/leads", { name: "我的线索", source: "website" }));
    expect(mine.data.ownerId).toBe(f.tenants.a.users["sales-representative"].id);
    expect((await rep.get(`/v1/records/leads/${others.data.id}`)).status).toBe(200);
    expect((await rep.patch(`/v1/records/leads/${others.data.id}`, { name: "偷改" })).status).toBe(403);
    expect((await rep.patch(`/v1/records/leads/${mine.data.id}`, { name: "我改我的" })).status).toBe(200);
    expect((await rep.del(`/v1/records/leads/${mine.data.id}`)).status).toBe(403);
    const assign = await rep.patch(`/v1/records/leads/${mine.data.id}`, { ownerId: f.tenants.a.users["sales-manager"].id });
    expect(assign.status).toBe(403);
    expect((await j<{ error: { message: string } }>(assign)).error.message).toBe("你没有权限做这个操作");
  });

  it("「我负责的」切换只列自己负责的（R-01）", async () => {
    const f = await fixtures();
    const rep = await as("a", "sales-representative");
    const list = await j<{ data: { ownerId: string }[] }>(await rep.get("/v1/records/leads?scope=mine&pageSize=200"));
    expect(list.data.length).toBeGreaterThan(0);
    expect(list.data.every((r) => r.ownerId === f.tenants.a.users["sales-representative"].id)).toBe(true);
  });

  it("销售经理：能改别人的、能指派；只能删自己建的", async () => {
    const f = await fixtures();
    const mgr = await as("a", "sales-manager");
    const rep = await as("a", "sales-representative");
    const repLead = await j<Created>(await rep.post("/v1/records/leads", { name: "业务员建的", source: "website" }));
    expect((await mgr.patch(`/v1/records/leads/${repLead.data.id}`, { ownerId: f.tenants.a.users["sales-manager"].id })).status).toBe(200);
    expect((await mgr.del(`/v1/records/leads/${repLead.data.id}`)).status).toBe(403);
    const own = await j<Created>(await mgr.post("/v1/records/leads", { name: "经理建的", source: "website" }));
    expect((await mgr.del(`/v1/records/leads/${own.data.id}`)).status).toBe(200);
    expect((await mgr.get(`/v1/records/leads/${own.data.id}`)).status).toBe(404);
  });

  it("管理员专属接口对销售人员和经理返回 403", async () => {
    for (const role of ["sales-representative", "sales-manager"] as const) {
      const c = await as("a", role);
      for (const path of ["/v1/members", "/v1/roles", "/v1/invitations"]) expect((await c.get(path)).status, `${role} ${path}`).toBe(403);
      expect((await c.patch("/v1/tenant", { approvalsEnabled: true })).status).toBe(403);
      expect((await c.post("/v1/custom-fields", { object: "leads", name: "x", type: "text" })).status).toBe(403);
      expect((await c.get("/v1/platform/tenants")).status).toBe(403);
    }
  });

  it("自定义角色：只读线索的角色不能新建、看不到公司", async () => {
    const f = await fixtures();
    const boss = await as("a", "admin");
    const role = await j<{ id: string }>(
      await boss.post("/v1/roles", {
        key: "viewer",
        name: "只读",
        permissions: { pages: ["*"], objects: { leads: { view: "all", create: false, edit: "none", delete: "none" } }, capabilities: [] },
      }),
    );
    const uid = f.tenants.a.users["sales-representative"].id;
    expect((await boss.patch(`/v1/members/${uid}`, { roleId: role.id })).status).toBe(200);
    const check = await j<{ result: string }>(await boss.get(`/v1/roles/check?userId=${uid}&object=leads&action=create`));
    expect(check.result).toBe("deny");
    const rep = await as("a", "sales-representative");
    expect((await rep.post("/v1/records/leads", { name: "x", source: "ai" })).status).toBe(403);
    expect((await rep.get("/v1/records/companies")).status).toBe(403);
    expect((await boss.del(`/v1/roles/${role.id}`)).status).toBe(409);
    const repRole = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    await boss.patch(`/v1/members/${uid}`, { roleId: repRole.data.find((r) => r.key === "sales-representative")!.id });
    expect((await boss.del(`/v1/roles/${role.id}`)).status).toBe(200);
  });
});
