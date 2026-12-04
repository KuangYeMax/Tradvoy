import { describe, expect, it } from "vitest";
import { as, j, ownOnly } from "./helpers.ts";

describe("详情编辑提示", () => {
  it("查看权限不等同于编辑，跨公司仍不返回详情", async () => {
    const owner = await as("a", "admin");
    const outside = await as("b", "admin");
    const created = await owner.post("/v1/records/leads", { name: "可读但不可写的详情", source: "website" });
    expect(created.status).toBe(201);
    const id = (await j<{ data: { id: string } }>(created)).data.id;
    const path = "/v1/records/leads/" + id;
    const editable = await owner.get(path);
    expect(editable.status).toBe(200);
    expect(await j(editable)).toMatchObject({ editable: true, data: { id } });

    const viewer = await ownOnly(owner, { leads: { view: "all", create: false, edit: "none", delete: "none" } });
    const read = await viewer.who.get(path);
    expect(read.status).toBe(200);
    expect(await j(read)).toMatchObject({ editable: false, data: { id } });
    const scoped = await ownOnly(owner, { leads: { view: "all", create: false, edit: "own", delete: "none" } });
    const visible = await scoped.who.get(path);
    expect(visible.status).toBe(200);
    expect(await j(visible)).toMatchObject({ editable: false });
    expect((await outside.get(path)).status).toBe(404);
  });
});
