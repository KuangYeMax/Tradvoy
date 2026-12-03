import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly, type Client } from "./helpers.ts";

async function create(who: Client, object: string, data: Record<string, unknown>) {
  const r = await who.post(`/v1/records/${object}`, data);
  expect(r.status, await r.clone().text()).toBe(201);
  return (await j<{ data: { id: string } }>(r)).data.id;
}

describe("记录详情的回归", () => {
  it("金额拒绝负数，0 与空值仍不同；创建、修改和批量使用相同校验", async () => {
    const a = await as("a", "admin");
    const parent = await create(a, "companies", { name: "金额验证公司", source: "website" });
    const base = { name: "金额验证商机", companyId: parent, source: "website" };
    const url = "/v1/records/opportunities";
    for (const amount of [-5, "-0.01"]) {
      const r = await a.post(url, { ...base, amount });
      expect(r.status).toBe(400);
      expect((await r.text()).includes("amount")).toBe(true);
    }
    const id = await create(a, "opportunities", { ...base, amount: 0 });
    const patch = await a.patch(`${url}/${id}`, { amount: -5 });
    expect(patch.status).toBe(400);
    const bulk = await a.post(`${url}/bulk`, { ids: [id], action: "update", patch: { amount: "-5" } });
    expect(bulk.status).toBe(400);
    expect((await j<{ data: { amount: string } }>(await a.get(`${url}/${id}`))).data.amount).toBe("0.00");
    expect((await a.patch(`${url}/${id}`, { amount: null })).status).toBe(200);
    expect((await j<{ data: { amount: string | null } }>(await a.get(`${url}/${id}`))).data.amount).toBeNull();
  });

  it("动态只显示操作者当时能看、当前查看人仍能看的被移出联系人的名字", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id } = await ownOnly(boss, { contacts: { view: "own", edit: "none", create: false, delete: "none" } });
    const from = await create(boss, "companies", { name: "原供应商", source: "website", ownerId: id });
    const to = await create(boss, "companies", { name: "新供应商", source: "website", ownerId: id });
    const visible = await create(boss, "contacts", { name: "可见采购代表", companyId: from, ownerId: id, gender: "unknown" });
    const hidden = await create(boss, "contacts", { name: "不可见采购代表", companyId: from, gender: "unknown" });
    const opp = await create(boss, "opportunities", { name: "迁移商机", source: "website", companyId: from, ownerId: id });
    await admin((c) =>
      c.query(
        "INSERT INTO app.opportunity_contacts (tenant_id, opportunity_id, contact_id) SELECT o.tenant_id, o.id, c.id FROM app.opportunities o CROSS JOIN app.contacts c WHERE o.id=$1 AND c.id=ANY($2::uuid[])",
        [opp, [visible, hidden]],
      ),
    );
    expect((await rep.patch(`/v1/records/opportunities/${opp}`, { companyId: to })).status).toBe(200);
    type Event = { action: string; changes: Record<string, unknown>; recordLabels: Record<string, Record<string, string>> };
    const history = async (who: Client) => (await j<{ data: Event[] }>(await who.get(`/v1/records/opportunities/${opp}/timeline`))).data;
    const events = await history(boss);
    expect(events.find((e) => e.action === "record.update")?.recordLabels.companyId).toEqual({ [from]: "原供应商", [to]: "新供应商" });
    const removed = events.filter((e) => e.action === "opportunity.contactRemoved");
    expect(removed).toHaveLength(2);
    expect(removed.find((e) => e.changes.contactId === visible)?.recordLabels.contactId).toEqual({ [visible]: "可见采购代表" });
    expect(removed.find((e) => e.changes.contactId === hidden)?.recordLabels.contactId).toBeUndefined();
    expect(JSON.stringify(await history(rep))).not.toContain(hidden);
    expect(JSON.stringify(events)).not.toContain("showContactName");
  });

  it("详情任务数按可见的未删除任务算，不返回另一公司记录的计数", async () => {
    const boss = await as("a", "admin");
    const other = await as("b", "admin");
    const { who: rep, id } = await ownOnly(boss, { tasks: { view: "own", edit: "none", create: false, delete: "none" } });
    const companyId = await create(boss, "companies", { name: "计数公司", source: "website", ownerId: id });
    const opportunityId = await create(boss, "opportunities", { name: "计数商机", source: "website", companyId, ownerId: id });
    const base = { companyId, opportunityId, status: "open" };
    await create(boss, "tasks", { ...base, name: "可见任务", ownerId: id });
    await create(boss, "tasks", { ...base, name: "隐藏任务" });
    const deleted = await create(boss, "tasks", { ...base, name: "已删除任务", ownerId: id });
    expect((await boss.del(`/v1/records/tasks/${deleted}`)).status).toBe(200);
    const path = `/v1/records/opportunities/${opportunityId}`;
    expect((await j<{ relatedTaskCount: number }>(await boss.get(path))).relatedTaskCount).toBe(2);
    expect((await j<{ relatedTaskCount: number }>(await rep.get(path))).relatedTaskCount).toBe(1);
    const missing = await other.get(path);
    expect(missing.status).toBe(404);
    expect(await missing.text()).not.toContain("relatedTaskCount");
  });
});
