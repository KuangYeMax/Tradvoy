// 保存视图（VW-01、VW-02）：可见范围、只有创建人能改删、拖动排序、跨公司隔离。
import { describe, expect, it } from "vitest";
import { as, j } from "./helpers.ts";

type View = { id: string; name: string; visibility: string; mine: boolean; sort: number; state: Record<string, unknown> };
const state = { mode: "list", filter: { source: ["exhibition"] }, sort: "-updatedAt", cols: ["name", "statusId"] };

describe("保存视图", () => {
  it("仅自己的视图别人看不到；公司全员的大家都看得到但只有创建人能改删", async () => {
    const rep = await as("a", "sales-representative");
    const mgr = await as("a", "sales-manager");
    const mine = await j<{ data: View }>(await rep.post("/v1/views", { object: "leads", name: "我的展会线索", state }));
    expect(mine.data).toMatchObject({ visibility: "private", mine: true, state: { mode: "list", filter: { source: ["exhibition"] } } });
    const shared = await j<{ data: View }>(await rep.post("/v1/views", { object: "leads", name: "全员视图", visibility: "company", state }));
    expect(shared.data.sort).toBeGreaterThan(mine.data.sort);

    const seen = await j<{ data: View[] }>(await mgr.get("/v1/views?object=leads"));
    const ids = seen.data.map((v) => v.id);
    expect(ids).toContain(shared.data.id);
    expect(ids).not.toContain(mine.data.id);
    expect(seen.data.find((v) => v.id === shared.data.id)?.mine).toBe(false);

    expect((await mgr.patch(`/v1/views/${shared.data.id}`, { name: "改名" })).status).toBe(404);
    expect((await mgr.del(`/v1/views/${shared.data.id}`)).status).toBe(404);
    const renamed = await j<{ data: View }>(await rep.patch(`/v1/views/${shared.data.id}`, { name: "全员视图 2" }));
    expect(renamed.data).toMatchObject({ name: "全员视图 2", visibility: "company", state });
    const afterRename = await j<{ data: View[] }>(await mgr.get("/v1/views?object=leads"));
    expect(afterRename.data.find((v) => v.id === shared.data.id)).toMatchObject({ name: "全员视图 2", visibility: "company" });
    const changed = await j<{ data: View }>(await rep.patch(`/v1/views/${shared.data.id}`, { state: { mode: "kanban" } }));
    expect(changed.data).toMatchObject({ name: "全员视图 2", visibility: "company", state: { mode: "kanban" } });

    await rep.post("/v1/views/reorder", { ids: [shared.data.id, mine.data.id] });
    const after = await j<{ data: View[] }>(await rep.get("/v1/views?object=leads"));
    const mineOnly = after.data.filter((v) => v.mine).map((v) => v.id);
    expect(mineOnly.indexOf(shared.data.id)).toBeLessThan(mineOnly.indexOf(mine.data.id));

    expect((await rep.del(`/v1/views/${mine.data.id}`)).status).toBe(200);
    expect((await rep.del(`/v1/views/${shared.data.id}`)).status).toBe(200);
  });

  it("别的公司看不到；状态字段校验", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const v = await j<{ data: View }>(await a.post("/v1/views", { object: "companies", name: "A 公司视图", visibility: "company", state }));
    const seenB = await j<{ data: View[] }>(await b.get("/v1/views?object=companies"));
    expect(seenB.data.map((x) => x.id)).not.toContain(v.data.id);
    expect((await b.patch(`/v1/views/${v.data.id}`, { name: "x" })).status).toBe(404);
    expect((await a.post("/v1/views", { object: "companies", name: "", state })).status).toBe(400);
    expect((await a.post("/v1/views", { object: "companies", name: "坏", state: { mode: "grid" } })).status).toBe(400);
    expect((await a.post("/v1/views", { object: "audit", name: "坏", state })).status).toBe(400);
    await a.del(`/v1/views/${v.data.id}`);
  });
});
