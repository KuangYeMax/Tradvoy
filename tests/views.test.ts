// 保存视图（VW-01、VW-02）：可见范围、只有创建人能改删、拖动排序、跨公司隔离。
import { describe, expect, it } from "vitest";
import { as, j } from "./helpers.ts";

type View = { id: string; name: string; visibility: string; mine: boolean; configurationRestricted: boolean; sort: number; state: Record<string, unknown> };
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
    expect(seen.data.find((v) => v.id === shared.data.id)).toMatchObject({ mine: false, configurationRestricted: false });

    expect((await mgr.patch(`/v1/views/${shared.data.id}`, { name: "改名" })).status).toBe(404);
    expect((await mgr.del(`/v1/views/${shared.data.id}`)).status).toBe(404);
    const rename = await rep.patch(`/v1/views/${shared.data.id}`, { name: "全员视图 2" });
    expect(rename.status).toBe(200);
    expect((await j<{ data: View }>(rename)).data).toMatchObject({ name: "全员视图 2", visibility: "company", state });
    const switchLayout = await rep.patch(`/v1/views/${shared.data.id}`, { state: { mode: "kanban", cols: ["name"] } });
    expect(switchLayout.status).toBe(200);
    expect((await j<{ data: View }>(switchLayout)).data).toMatchObject({
      name: "全员视图 2",
      visibility: "company",
      state: { mode: "kanban", cols: ["name"] },
    });
    const byColleague = async () => (await j<{ data: View[] }>(await mgr.get("/v1/views?object=leads"))).data.find((v) => v.id === shared.data.id);
    expect(await byColleague()).toMatchObject({ name: "全员视图 2", visibility: "company", state: { mode: "kanban" } });

    expect((await rep.patch(`/v1/views/${shared.data.id}`, { visibility: "private" })).status).toBe(200);
    expect(await byColleague()).toBeUndefined();
    expect((await rep.patch(`/v1/views/${shared.data.id}`, { visibility: "company" })).status).toBe(200);
    expect(await byColleague()).toMatchObject({ visibility: "company" });

    await rep.post("/v1/views/reorder", { object: "leads", ids: [shared.data.id, mine.data.id] });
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
  it("按编号只读取当前对象下可见的视图，撤销共享后不再返回", async () => {
    const owner = await as("a", "admin");
    const colleague = await as("a", "sales-manager");
    const outside = await as("b", "admin");
    const made = await owner.post("/v1/views", { object: "leads", name: "按编号读取", visibility: "company", state });
    expect(made.status).toBe(201);
    const { id } = (await j<{ data: View }>(made)).data;
    const url = `/v1/views/${id}?object=leads`;
    const r = await colleague.get(url);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect((await j<{ data: View }>(r)).data).toMatchObject({ id, mine: false, configurationRestricted: false, state });
    expect((await outside.get(url)).status).toBe(404);
    expect((await owner.get(`/v1/views/${id}?object=contacts`)).status).toBe(404);
    expect((await owner.get("/v1/views/not-an-id?object=leads")).status).toBe(400);
    expect((await owner.patch(`/v1/views/${id}`, { visibility: "private" })).status).toBe(200);
    expect((await colleague.get(url)).status).toBe(404);
    expect((await owner.get(url)).status).toBe(200);
    expect((await owner.del(`/v1/views/${id}`)).status).toBe(200);
    expect((await owner.get(url)).status).toBe(404);
  });
  it("覆盖原视图只写配置；同一旧版本并发保存时只有一个成功", async () => {
    const owner = await as("a", "admin");
    const colleague = await as("a", "sales-manager");
    const outside = await as("b", "admin");
    const made = await owner.post("/v1/views", { object: "leads", name: "只改配置", visibility: "company", icon: "star", state });
    expect(made.status).toBe(201);
    const initial = (await j<{ data: View }>(made)).data;
    const detail = `/v1/views/${initial.id}?object=leads`;
    const write = `/v1/views/${initial.id}/state?object=leads`;
    const version = (await j<{ stateVersion: string }>(await owner.get(detail))).stateVersion;
    expect(version).toMatch(/^[a-f0-9]{64}$/);
    expect(await j(await colleague.get(detail))).not.toHaveProperty("stateVersion");
    expect((await owner.patch(`/v1/views/${initial.id}`, { name: "同一视图新名称", visibility: "private" })).status).toBe(200);
    expect((await j<{ stateVersion: string }>(await owner.get(detail))).stateVersion).toBe(version);
    const proposal = { expectedStateVersion: version, state: { mode: "list", q: "新配置甲" } };
    expect((await colleague.put(write, proposal)).status).toBe(404);
    expect((await outside.put(write, proposal)).status).toBe(404);
    expect((await owner.put(write, { ...proposal, name: "不接受元数据" })).status).toBe(400);
    expect((await owner.put(write, { ...proposal, state: { mode: "list", filter: { cf_unknown: ["旧字段"] } } })).status).toBe(400);
    const [a, b] = await Promise.all([owner.put(write, proposal), owner.put(write, { ...proposal, state: { mode: "list", q: "新配置乙" } })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const saved = await j<{ data: View; stateVersion: string }>(a.status === 200 ? a : b);
    expect(saved.stateVersion).not.toBe(version);
    expect(saved.data).toMatchObject({
      id: initial.id,
      name: "同一视图新名称",
      visibility: "private",
      icon: "star",
      sort: initial.sort,
      state: { mode: "list", q: a.status === 200 ? "新配置甲" : "新配置乙" },
    });
    expect(await j(a.status === 409 ? a : b)).toMatchObject({ error: { code: "SAVED_VIEW_STATE_CONFLICT" } });
    expect(await j(await owner.get(detail))).toEqual(saved);
    expect((await owner.del(`/v1/views/${initial.id}`)).status).toBe(200);
  });

  it("旧视图被裁剪时不发保存版本，也不允许覆盖原配置", async () => {
    const owner = await as("a", "admin");
    const raw = { mode: "list", filter: { cf_old: ["旧配置"] } };
    const made = await j<{ data: View }>(await owner.post("/v1/views", { object: "leads", name: "旧条件", visibility: "private", state: raw }));
    const path = `/v1/views/${made.data.id}`;
    const detail = await j(await owner.get(path + "?object=leads"));
    expect(detail).toMatchObject({ data: { configurationRestricted: true } });
    expect(detail).not.toHaveProperty("stateVersion");
    expect((await owner.put(path + "/state?object=leads", { expectedStateVersion: "0".repeat(64), state: { mode: "list" } })).status).toBe(403);
    expect(await j(await owner.get(path + "?object=leads"))).toEqual(detail);
    await owner.del(path);
  });
  it("分页有上限；同一人并发新建有序，重排只移动本对象选中的本人视图", async () => {
    const a = await as("a", "admin");
    const manager = await as("a", "sales-manager");
    const b = await as("b", "admin");
    const add = async (who: typeof a, object: string, name: string) => {
      const r = await who.post("/v1/views", { object, name, state: { mode: "list" }, visibility: "company" });
      expect(r.status).toBe(201);
      return (await j<{ data: View }>(r)).data;
    };
    const [one, two, three] = (await Promise.all(["甲", "乙", "丙"].map((name) => add(a, "tasks", name)))).sort((x, y) => x.sort - y.sort);
    expect(new Set([one.sort, two.sort, three.sort]).size).toBe(3);
    const other = await add(a, "opportunities", "同一公司另一对象");
    const teammate = await add(manager, "tasks", "同事的共享视图");
    const tenantB = await add(b, "tasks", "另一家公司");
    expect((await a.get("/v1/views?object=tasks&pageSize=101")).status).toBe(400);
    expect(
      (
        await a.post("/v1/views/reorder", {
          object: "tasks",
          ids: [tenantB.id, three.id, teammate.id, other.id, one.id, three.id],
        })
      ).status,
    ).toBe(200);
    type Page = { data: View[]; meta: { hasMore: boolean; pageSize: number } };
    const first = await j<Page>(await a.get("/v1/views?object=tasks&pageSize=2"));
    const second = await j<Page>(await a.get("/v1/views?object=tasks&pageSize=2&page=2"));
    expect(first.meta).toMatchObject({ hasMore: true, pageSize: 2 });
    expect(second.meta.hasMore).toBe(false);
    expect([...first.data, ...second.data].map((v) => v.id)).toEqual([three.id, two.id, one.id, teammate.id]);
    expect((await j<Page>(await a.get("/v1/views?object=opportunities"))).data).toEqual([expect.objectContaining({ id: other.id, sort: other.sort })]);
    expect((await j<Page>(await b.get("/v1/views?object=tasks"))).data).toEqual([expect.objectContaining({ id: tenantB.id, sort: tenantB.sort })]);
  });
  it("共享配置不向同事返回自由文本、自定义条件或关联；固定选项可用，原配置仍可由本人打开", async () => {
    const owner = await as("a", "admin");
    const colleague = await as("a", "sales-manager");
    const input = {
      mode: "list",
      q: "内部备注字样",
      sort: "companyId",
      group: "stageId",
      cols: ["name", "companyId", "cf_private"],
      filter: { source: ["website"], companyId: ["内部关联编号"], cf_private: ["内部配置"], description: ["内部值"] },
    };
    const hot = await owner.post("/v1/views", { object: "opportunities", name: "共享安全示例", visibility: "company", state: input });
    expect(hot.status).toBe(201);
    const created = (await j<{ data: View }>(hot)).data;
    expect(created.state.q).toBe(input.q);
    const result = await j<{ data: View[] }>(await colleague.get("/v1/views?object=opportunities"));
    const seen = result.data.find((row) => row.id === created.id)!;
    expect(seen.configurationRestricted).toBe(true);
    expect(seen.state).toEqual({ mode: "list", group: "stageId", cols: ["name"], filter: { source: ["website"] } });
    const detail = await colleague.get(`/v1/views/${created.id}?object=opportunities`);
    expect(detail.status).toBe(200);
    expect((await j<{ data: View }>(detail)).data).toEqual(seen);
    const again = await j<{ data: View[] }>(await owner.get("/v1/views?object=opportunities"));
    expect(again.data.find((row) => row.id === created.id)?.state.q).toBe(input.q);
    await owner.del("/v1/views/" + created.id);
  });
});
