import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly, type Client } from "./helpers.ts";

const path = "/v1/records/opportunities";
const grouping = path + "/groups?by=stageId";
type Groups = { data: { value: string; count: number; amounts: { currency: string; amount: string }[] }[] };
type Rec = { data: { id: string; stageId: string } };
async function rows(who: Client, suffix = "") {
  const response = await who.get(grouping + suffix);
  expect(response.status).toBe(200);
  const { data } = await j<Groups>(response);
  return Object.fromEntries(data.map((g) => [g.value, { n: g.count, amounts: Object.fromEntries(g.amounts.map((a) => [a.currency, a.amount])) }]));
}
async function company(who: Client, name: string) {
  const response = await who.post("/v1/records/companies", { name, source: "website" });
  expect(response.status).toBe(201);
  return (await j<Rec>(response)).data.id;
}
async function stageFor(companyId: string) {
  return admin(async (db) => {
    const key = "test-" + randomUUID();
    const { rows: options } = await db.query<{ id: string }>(
      `INSERT INTO app.options(tenant_id, set_key, key, label, sort)
       SELECT tenant_id, 'stage', $2, $2, 999 FROM app.companies WHERE id = $1 RETURNING id`,
      [companyId, key],
    );
    return options[0]!.id;
  });
}
async function opportunity(who: Client, companyId: string, name: string, amount: string | null, currency: string, stageId: string) {
  const response = await who.post(path, { companyId, name, amount, currency, stageId, source: "website" });
  expect(response.status).toBe(201);
  return (await j<Rec>(response)).data;
}

describe("商机看板增量汇总", () => {
  it("跨账号实时一致；批量、空金额、零、存量负数、阶段迁移和软删都与原 SQL 一致", async () => {
    const boss = await as("a", "admin");
    const manager = await as("a", "sales-manager");
    const other = await as("b", "admin");
    const tag = randomUUID();
    const co = await company(boss, tag);
    const firstStage = await stageFor(co);
    const stage = await stageFor(co);
    const filter = "&filter=" + encodeURIComponent(JSON.stringify({ companyId: co }));
    const a = await opportunity(boss, co, tag + " A", null, "USD", firstStage);
    const b = await opportunity(boss, co, tag + " B", null, "USD", firstStage);
    // API 已禁止新增负额，仍有可能读到上线前的存量数据；汇总不能裁掉它。
    await admin((db) => db.query("UPDATE app.opportunities SET amount = -1.13 WHERE id = $1", [b.id]));
    const c = await opportunity(boss, co, tag + " C", "0.00", "EUR", firstStage);
    expect((await rows(manager))[firstStage]).toEqual((await rows(boss, filter))[firstStage]);
    expect((await rows(manager))[a.stageId]).toEqual({ n: 3, amounts: { USD: "-1.13", EUR: "0.00" } });
    expect((await boss.post(path + "/bulk", { ids: [a.id, b.id], action: "update", patch: { stageId: stage, amount: "9.99" } })).status).toBe(200);
    expect((await rows(manager))[stage]).toEqual({ n: 2, amounts: { USD: "19.98" } });
    const sameBucket = await Promise.all([boss.patch(path + "/" + a.id, { amount: "0.01" }), manager.patch(path + "/" + b.id, { amount: "0.02" })]);
    expect(sameBucket.map((r) => r.status)).toEqual([200, 200]);
    expect((await rows(manager))[stage]).toEqual({ n: 2, amounts: { USD: "0.03" } });
    expect((await boss.patch(path + "/" + b.id, { amount: null, currency: "EUR" })).status).toBe(200);
    await admin(async (db) => {
      await db.query("BEGIN");
      await db.query("UPDATE app.opportunities SET amount = 999.99 WHERE id = $1", [a.id]);
      await db.query("ROLLBACK");
    });
    expect((await boss.del(path + "/" + c.id)).status).toBe(200);
    expect((await rows(manager))[stage]).toEqual((await rows(boss, filter))[stage]);
    expect((await rows(manager))[stage]).toEqual({ n: 2, amounts: { USD: "0.01" } });
    expect((await rows(manager))[firstStage]).toBeUndefined();
    expect((await rows(other))[stage]).toBeUndefined();
    expect((await boss.post(path + "/bulk", { ids: [a.id, b.id], action: "delete" })).status).toBe(200);
    expect((await rows(manager))[stage]).toBeUndefined();
  });

  it("按本人、搜索和限制规则回退，不能读取未授权汇总", async () => {
    const boss = await as("a", "admin");
    const member = await ownOnly(boss, { opportunities: { view: "all", create: true, edit: "own", delete: "none" } });
    const tag = randomUUID();
    const co = await company(member.who, tag);
    const stage = await stageFor(co);
    const visible = await opportunity(member.who, co, tag + " 本人", "15.00", "USD", stage);
    const hidden = await opportunity(boss, co, tag + " 他人", "70.00", "USD", stage);
    const own = { [visible.stageId]: { n: 1, amounts: { USD: "15.00" } } };
    expect((await rows(member.who))[visible.stageId]).toEqual({ n: 2, amounts: { USD: "85.00" } });
    expect(await rows(member.who, "&scope=mine")).toEqual(own);
    expect(await rows(member.who, "&q=" + encodeURIComponent(tag + " 本人"))).toEqual(own);
    const res = await boss.post("/v1/data-rules", {
      key: "stage-" + tag.slice(0, 8),
      name: "只允许看指定商机",
      object: "opportunities",
      roleIds: [],
      userIds: [member.id],
      kind: "restrict",
      ops: { view: { type: "ids", ids: [visible.id] } },
    });
    expect(res.status).toBe(201);
    expect(await rows(member.who)).toEqual(own);
    expect((await rows(boss))[hidden.stageId]).toEqual({ n: 2, amounts: { USD: "85.00" } });
  });
});
