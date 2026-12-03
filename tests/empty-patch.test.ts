import { expect, it } from "vitest";
import { app, as, j } from "./helpers.ts";

async function emptyPatches(path: string, auth: Record<string, string>) {
  return [
    await app.request(path, { method: "PATCH", headers: auth }),
    await app.request(path, { method: "PATCH", headers: { ...auth, "content-type": "application/json" }, body: "{}" }),
  ];
}

it("个人资料空更新正常返回，仍可修改有值的资料", async () => {
  const user = await as("a", "sales-representative");
  for (const r of await emptyPatches("/v1/me", user.auth)) {
    expect(r.status).toBe(200);
    expect(await j(r)).toEqual({ ok: true });
  }
  expect((await user.patch("/v1/me", { name: "资料更新回归" })).status).toBe(200);
  expect(await j(await user.get("/v1/auth/me"))).toMatchObject({ user: { name: "资料更新回归" } });
});

it("自定义字段空更新返回现值，不跳过权限或记录存在性", async () => {
  const boss = await as("a", "admin");
  const created = await boss.post("/v1/custom-fields", { object: "companies", name: "空更新回归", type: "text" });
  expect(created.status).toBe(201);
  const initial = await j<{ data: { id: string } }>(created);
  const route = `/v1/custom-fields/${initial.data.id}`;
  for (const r of await emptyPatches(route, boss.auth)) {
    expect(r.status).toBe(200);
    expect(await j(r)).toEqual(initial);
  }
  expect((await (await as("b", "admin")).patch(route, {})).status).toBe(404);
  expect((await (await as("a", "sales-representative")).patch(route, {})).status).toBe(403);
  const renamed = await boss.patch(route, { name: "字段已更新" });
  expect(renamed.status).toBe(200);
  expect(await j(renamed)).toMatchObject({ data: { name: "字段已更新" } });
});

it("成员和角色空更新正常返回，仍查权限和记录是否存在", async () => {
  const boss = await as("a", "admin");
  const foreign = await as("b", "admin");
  const seller = await as("a", "sales-representative");
  const memberId = (await j<{ user: { id: string } }>(await seller.get("/v1/auth/me"))).user.id;
  const roleId = (await j<{ data: { id: string }[] }>(await boss.get("/v1/roles"))).data[0].id;
  for (const route of [`/v1/members/${memberId}`, `/v1/roles/${roleId}`]) {
    for (const r of await emptyPatches(route, boss.auth)) {
      expect(r.status).toBe(200);
      expect(await j(r)).toEqual({ ok: true });
    }
    expect((await foreign.patch(route, {})).status).toBe(404);
    expect((await seller.patch(route, {})).status).toBe(403);
  }
});
