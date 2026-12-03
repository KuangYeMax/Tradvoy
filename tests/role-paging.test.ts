import { expect, it } from "vitest";
import { bound, admin, as, client, fixtures, j, login } from "./helpers.ts";

type RolePage = { data: { id: string; key: string; builtin: boolean; memberCount: number }[]; meta: { page: number; pageSize: number; total: number } };

it("角色列表保留内置优先，按页聚合当前公司成员数", async () => {
  const platform = await login((await fixtures()).platformAdmin.email);
  const provisioned = await platform.post("/v1/platform/tenants", { name: "角色分页公司", adminEmail: "roles-paging@invite.example" });
  expect(provisioned.status).toBe(201);
  const { id, link } = await j<{ id: string; link: string }>(provisioned);
  const session = await client().post("/v1/public/invitations/accept", {
    token: link.split("/invite#")[1],
    name: "角色管理员",
    password: "Paging#2026",
  });
  expect(session.status).toBe(200);
  const boss = await bound(session.headers.get("set-cookie")!.split(";")[0]);
  const inserted = await admin(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO app.roles(tenant_id,id,key,name,created_at)
       SELECT $1, ('20000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, 'page-role-'||n, '分页角色', '2026-01-01'
       FROM generate_series(1,21) n RETURNING id`,
      [id],
    );
    return rows.map((r) => r.id).sort();
  });
  const first = await j<RolePage>(await boss.get("/v1/roles"));
  expect(first.meta).toEqual({ page: 1, pageSize: 20, total: 24 });
  expect(first.data.slice(0, 3).every((role) => role.builtin)).toBe(true);
  expect(first.data.find((role) => role.key === "admin")?.memberCount).toBe(1);
  expect(first.data.slice(3).map((role) => role.id)).toEqual(inserted.slice(0, 17));
  const second = await j<RolePage>(await boss.get("/v1/roles?page=2"));
  expect(second.meta).toEqual({ page: 2, pageSize: 20, total: 24 });
  expect(second.data.map((role) => role.id)).toEqual(inserted.slice(17));
  expect(second.data.every((role) => role.memberCount === 0)).toBe(true);
  expect(await j(await boss.get("/v1/roles?page=3"))).toEqual({ data: [], meta: { page: 3, pageSize: 20, total: 24 } });
  const other = await j<RolePage>(await (await as("b", "admin")).get("/v1/roles"));
  expect(other.data.every((role) => !inserted.includes(role.id))).toBe(true);
  expect((await boss.get("/v1/roles?pageSize=201")).status).toBe(400);
});
