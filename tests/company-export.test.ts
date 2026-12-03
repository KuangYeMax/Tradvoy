import { expect, it } from "vitest";
import { admin, as, j } from "./helpers.ts";

it("公司 CSV 按角色、本人范围、现有筛选和软删隔离，不带人员与原始自定义字段", async () => {
  const boss = await as("a", "admin");
  const manager = await as("a", "sales-manager");
  const rep = await as("a", "sales-representative");
  const outside = await as("b", "admin");
  const route = "/v1/records/companies";
  const make = async (who: typeof boss, title: string, source = "website") => {
    const r = await who.post(route, { name: `公司导出样本 ${title}`, source });
    expect(r.status).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const mine = await make(manager, "本人");
  await make(boss, "同事");
  await make(manager, "不同来源", "exhibition");
  const removed = await make(manager, "已删");
  await make(outside, "别家公司");
  expect((await boss.del(route + "/" + removed)).status).toBe(200);
  await admin((db) => db.query("update app.companies set custom = $1 where id=$2", [JSON.stringify({ secret: "不能出现在文件中" }), mine]));
  const query = `?q=${encodeURIComponent("公司导出样本")}&filter=${encodeURIComponent(JSON.stringify({ source: ["website"] }))}`;
  expect((await rep.get(route + "/export" + query)).status).toBe(403);
  const all = await manager.get(route + "/export" + query);
  expect(all.status).toBe(200);
  expect(all.headers.get("content-disposition")).toBe('attachment; filename="companies.csv"');
  const csv = await all.text();
  expect(csv).toContain("公司导出样本 本人");
  expect(csv).toContain("公司导出样本 同事");
  for (const excluded of ["不同来源", "已删", "别家公司", "不能出现在文件中", '"ownerId"', '"tenantId"', '"createdBy"']) expect(csv).not.toContain(excluded);
  const own = await (await manager.get(route + "/export" + query + "&scope=mine")).text();
  expect(own).toContain("公司导出样本 本人");
  expect(own).not.toContain("公司导出样本 同事");
});
