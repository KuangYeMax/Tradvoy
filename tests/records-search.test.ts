// 名称搜索仍按 PostgreSQL 原来的 ILIKE 字面语义匹配，保留公司范围和精确分页。
import { describe, expect, it } from "vitest";
import { admin, as, fixtures, j } from "./helpers.ts";

describe("记录名称搜索", () => {
  it("大小写、中文、百分号和下划线按原语义匹配，其他公司不参与总数", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const names = ["搜索验收 Alpha", "搜索验收 ALPHA 中文", "搜索验收 alpha%_\\", "搜索验收 AlphaX", "搜索验收 中文", "搜索验收 Ångström"];
    for (const name of names) expect((await a.post("/v1/records/leads", { name, source: "website" })).status).toBe(201);
    expect((await b.post("/v1/records/leads", { name: names[0], source: "website" })).status).toBe(201);
    const tenant = (await fixtures()).tenants.a.id;
    for (const term of ["搜索验收 aLpHa", "中文", "%_\\", "ÅNGSTRÖM", "搜索验收 不存在"]) {
      const pattern = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
      const expected = await admin(async (c) => {
        const r = await c.query<{ id: string }>(
          "SELECT id FROM app.leads WHERE tenant_id = $1 AND deleted_at IS NULL AND name ILIKE $2 ORDER BY name ASC, id ASC",
          [tenant, pattern],
        );
        return r.rows.map((row) => row.id);
      });
      for (const page of [1, 2, 3]) {
        const response = await a.get(`/v1/records/leads?q=${encodeURIComponent(term)}&sort=name&pageSize=2&page=${page}`);
        expect(response.status).toBe(200);
        const result = await j<{ data: { id: string }[]; meta: { total: number } }>(response);
        expect(result.meta.total).toBe(expected.length);
        expect(result.data.map((row) => row.id)).toEqual(expected.slice((page - 1) * 2, page * 2));
      }
    }
  });

  it("创建、改名和归档后，候选立即和线索同步；短词不被候选漏掉", async () => {
    const a = await as("a", "admin");
    const created = await a.post("/v1/records/leads", { name: "事务联动旧名称", source: "website" });
    expect(created.status).toBe(201);
    const {
      data: { id },
    } = await j<{ data: { id: string } }>(created);
    const find = async (term: string) => {
      const res = await a.get(`/v1/records/leads?q=${encodeURIComponent(term)}`);
      expect(res.status).toBe(200);
      return (await j<{ data: { id: string }[] }>(res)).data.map((r) => r.id);
    };
    expect(await find("旧名称")).toContain(id);
    expect(await find("联动")).toContain(id);
    expect((await a.patch(`/v1/records/leads/${id}`, { name: "事务联动新标题" })).status).toBe(200);
    expect(await find("旧名称")).not.toContain(id);
    expect(await find("新标题")).toContain(id);
    expect((await a.del(`/v1/records/leads/${id}`)).status).toBe(200);
    expect(await find("新标题")).not.toContain(id);
  });
});
