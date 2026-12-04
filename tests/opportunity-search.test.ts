import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly, type Client } from "./helpers.ts";

const path = "/v1/records/opportunities";
const qs = (query: Record<string, string>) => "?" + new URLSearchParams(query);
type Created = { data: { id: string; stageId: string } };
type List = { data: { id: string }[]; meta: { total: number } };
type Groups = { data: { value: string; count: number; amounts: { currency: string; amount: string }[] }[] };

async function company(who: Client) {
  const r = await who.post("/v1/records/companies", { name: "商机搜索测试", source: "website" });
  expect(r.status).toBe(201);
  return (await j<Created>(r)).data.id;
}
async function add(who: Client, companyId: string, name: string, source: "website" | "ai", amount: string) {
  const r = await who.post(path, { name, companyId, source, currency: "USD", amount });
  expect(r.status).toBe(201);
  return (await j<Created>(r)).data;
}
async function list(who: Client, query: Record<string, string>) {
  const r = await who.get(path + qs(query));
  expect(r.status).toBe(200);
  return j<List>(r);
}
async function groups(who: Client, query: Record<string, string>) {
  const r = await who.get(path + "/groups" + qs({ by: "stageId", ...query }));
  expect(r.status).toBe(200);
  return (await j<Groups>(r)).data;
}

describe("商机索引与来源汇总", () => {
  it("稀有词和空命中走候选；大小写、字面百分号、短词、候选误命中和改名仍精确", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const ca = await company(a);
    const cb = await company(b);
    const item = await add(a, ca, "XTz-金额1234%", "website", "7.08");
    await add(a, ca, "XTz-金额9234", "website", "82.00");
    await add(b, cb, "XTz-金额1234%", "website", "50.00");
    const subset = { q: "xtz-金额1234" };
    expect((await list(a, subset)).data.map((r) => r.id)).toEqual([item.id]);
    expect(await groups(a, subset)).toEqual([{ value: item.stageId, count: 1, amounts: [{ currency: "USD", amount: "7.08" }] }]);
    expect((await list(a, { q: "34%" })).data.map((r) => r.id)).toEqual([item.id]);
    expect((await list(a, { q: "xt" })).meta.total).toBeGreaterThanOrEqual(2);
    expect((await list(a, { q: "XTz-不存在987" })).meta.total).toBe(0);
    expect(await groups(a, { q: "XTz-不存在987" })).toEqual([]);
    expect((await a.patch(path + "/" + item.id, { name: "变更商机名称 ZY981" })).status).toBe(200);
    expect(await groups(a, subset)).toEqual([]);
    expect((await list(a, { q: "zy981" })).data.map((r) => r.id)).toEqual([item.id]);
    expect((await a.del(path + "/" + item.id)).status).toBe(200);
    expect(await groups(a, { q: "zy981" })).toEqual([]);
    expect((await list(b, subset)).meta.total).toBe(1);
  });

  it("候选超过上限时依然返回完整总数和金额，不按索引上限截断", async () => {
    const who = await as("a", "admin");
    const co = await company(who);
    // 相邻用例会把随机 ID 写入公司和商机名称，不能用常见十六进制子串当唯一标记。
    const unrelated = await company(who);
    await add(who, unrelated, "模拟其他用例 222abc01", "website", "90.00");
    await add(who, unrelated, "模拟其他用例 333abc02", "website", "80.00");
    const marker = "QZJVXY";
    const search = { q: marker.toLowerCase() };
    const first = await add(who, co, marker, "website", "1.20");
    await admin(async (db) =>
      db.query(
        `INSERT INTO app.opportunities (tenant_id, name, company_id, owner_id, stage_id, amount, currency, source, created_by)
         SELECT o.tenant_id, $2::text || ' ' || i, o.company_id, o.owner_id, o.stage_id, o.amount, o.currency, o.source, o.created_by
         FROM app.opportunities o CROSS JOIN generate_series(1, 265) i WHERE o.id = $1`,
        [first.id, marker],
      ),
    );
    expect((await list(who, search)).meta.total).toBe(266);
    expect(await groups(who, search)).toEqual([{ value: first.stageId, count: 266, amounts: [{ currency: "USD", amount: "319.20" }] }]);
  });

  it("来源计数与原查询一致；修改来源立即更新；受限用户只见自己的记录", async () => {
    const a = await as("a", "admin");
    const mgr = await as("a", "sales-manager");
    const own = await ownOnly(a);
    const co = await company(own.who);
    const ownOpp = await add(own.who, co, "来源关联合成项 2901", "website", "10.00");
    await add(a, co, "来源关联合成项 2902", "ai", "80.00");
    const source = { filter: JSON.stringify({ source: ["website", "ai", "website"] }) };
    const all = await list(mgr, { ...source, page: "9999" });
    expect(all.data).toEqual([]);
    expect((await groups(mgr, source)).reduce((sum, row) => sum + row.count, 0)).toBe(all.meta.total);
    const ownResult = await list(own.who, source);
    expect(ownResult.data.map((r) => r.id)).toEqual([ownOpp.id]);
    expect(ownResult.meta.total).toBe(1);
    expect(await groups(own.who, source)).toEqual([{ value: ownOpp.stageId, count: 1, amounts: [{ currency: "USD", amount: "10.00" }] }]);
    expect((await list(own.who, { q: "2902" })).meta.total).toBe(0);
    const website = { filter: JSON.stringify({ source: "website" }) };
    const before = (await list(mgr, website)).meta.total;
    expect((await a.patch(path + "/" + ownOpp.id, { source: "ai" })).status).toBe(200);
    expect((await list(mgr, website)).meta.total).toBe(before - 1);
    expect((await list(mgr, source)).meta.total).toBe(all.meta.total);
    expect(await groups(own.who, website)).toEqual([]);
    expect((await list(mgr, { filter: JSON.stringify({ source: [] }) })).meta.total).toBe(0);
  });
});
