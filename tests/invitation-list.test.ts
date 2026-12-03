// 管理端邀请分页：有稳定顺序和作用域，过期邀请保留给管理员重发。
import { describe, expect, it } from "vitest";
import { admin, as, fixtures, j } from "./helpers.ts";

type Page = { data: { id: string; email: string; expiresAt: string; roleName: string }[]; meta: { page: number; pageSize: number; total: number } };

describe("邀请列表", () => {
  it("分页不重不漏，不把其他公司的邀请计入总数；仍显示过期未撤销的邀请", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const f = await fixtures();
    const issue = async (who: typeof a, key: "a" | "b", email: string) => {
      const roles = await j<{ data: { key: string; id: string }[] }>(await who.get("/v1/roles"));
      const roleId = roles.data.find((r) => r.key === "sales-representative")!.id;
      const response = await who.post("/v1/invitations", { email: `${email}@page-${key}.example`, roleId });
      expect(response.status).toBe(201);
      return (await j<{ invitation: { id: string } }>(response)).invitation.id;
    };
    const visible = [await issue(a, "a", "older"), await issue(a, "a", "tied"), await issue(a, "a", "expired")];
    const revoked = await issue(a, "a", "revoked");
    const outside = await issue(b, "b", "other");
    expect((await a.post(`/v1/invitations/${revoked}/revoke`, {})).status).toBe(200);
    await admin((c) =>
      c.query("UPDATE app.invitations SET created_at='2030-01-01T00:00:00Z' WHERE tenant_id=$1 AND id=ANY($2::uuid[])", [f.tenants.a.id, visible]),
    );
    await admin((c) => c.query("UPDATE app.invitations SET expires_at='2001-01-01T00:00:00Z' WHERE tenant_id=$1 AND id=$2", [f.tenants.a.id, visible[2]]));

    const p1 = await a.get("/v1/invitations?page=1&pageSize=2");
    const p2 = await a.get("/v1/invitations?page=2&pageSize=2");
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);
    const [first, second] = await Promise.all([j<Page>(p1), j<Page>(p2)]);
    expect(first.meta).toEqual({ page: 1, pageSize: 2, total: second.meta.total });
    expect(second.meta).toMatchObject({ page: 2, pageSize: 2, total: expect.any(Number) });
    const results = [...first.data, ...second.data];
    expect(results.slice(0, 3).map((r) => r.id)).toEqual([...visible].sort().reverse());
    expect(results.some((r) => r.id === visible[2] && r.expiresAt.startsWith("2001-"))).toBe(true);
    expect(results.map((r) => r.id)).not.toContain(outside);
    expect(results.map((r) => r.id)).not.toContain(revoked);
    expect((await a.get("/v1/invitations?pageSize=201")).status).toBe(400);
    expect((await (await as("a", "sales-representative")).get("/v1/invitations")).status).toBe(403);
  });
  it("待接受邀请返回本公司自定义角色的显示名，不依赖角色列表的页", async () => {
    const boss = await as("a", "admin");
    const role = await boss.post("/v1/roles", { key: "invite-name-regression", name: "邀请显示名", permissions: {} });
    expect(role.status).toBe(201);
    const { id: roleId } = await j<{ id: string }>(role);
    const issued = await boss.post("/v1/invitations", { email: "role-name@invites.example", roleId });
    expect(issued.status).toBe(201);
    const { invitation } = await j<{ invitation: { id: string; roleName: string } }>(issued);
    expect(invitation.roleName).toBe("邀请显示名");
    const { data } = await j<Page>(await boss.get("/v1/invitations?pageSize=20"));
    expect(data.find((row) => row.id === invitation.id)?.roleName).toBe("邀请显示名");
  });
});
