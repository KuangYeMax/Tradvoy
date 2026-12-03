// P-12 对外投影：可看主记录、不可看关联记录时，写入响应和动态时间线也不露关联引用（含旧值）；删除的内部恢复元数据不给页面。
import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly } from "./helpers.ts";

type Created = { data: { id: string } };
type Entry = { action: string; changes: Record<string, unknown> };

describe("关联引用按查看人裁剪（写入响应、动态）", () => {
  it("销售负责的商机挂在看不到的公司上：改商机的响应、动态里的新旧公司都是 null；管理员照常看到", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id: repId } = await ownOnly(boss);
    const co1 = await j<Created>(await boss.post("/v1/records/companies", { name: "看不到的公司一", source: "website" }));
    const co2 = await j<Created>(await boss.post("/v1/records/companies", { name: "看不到的公司二", source: "website" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", { name: "挂在别人公司的商机", companyId: co1.data.id, source: "website", ownerId: repId }),
    );
    // 写入响应
    const patched = await j<{ data: { name: string; companyId: string | null } }>(
      await rep.patch(`/v1/records/opportunities/${opp.data.id}`, { name: "销售改了名" }),
    );
    expect(patched.data).toMatchObject({ name: "销售改了名", companyId: null });
    const bossPatched = await j<{ data: { companyId: string | null } }>(
      await boss.patch(`/v1/records/opportunities/${opp.data.id}`, { companyId: co2.data.id }),
    );
    expect(bossPatched.data.companyId).toBe(co2.data.id);
    // 动态：创建时的公司、改公司的新旧值
    const tl = (await j<{ data: Entry[] }>(await rep.get(`/v1/records/opportunities/${opp.data.id}/timeline`))).data;
    const created = tl.find((e) => e.action === "record.create")!;
    expect(created.changes.companyId).toBeNull();
    expect(created.changes.name).toBe("挂在别人公司的商机");
    const moved = tl.find((e) => e.action === "record.update" && "companyId" in e.changes)!;
    expect(moved.changes.companyId).toEqual([null, null]);
    expect(JSON.stringify(tl)).not.toContain(co1.data.id);
    expect(JSON.stringify(tl)).not.toContain(co2.data.id);
    const bossTl = (await j<{ data: Entry[] }>(await boss.get(`/v1/records/opportunities/${opp.data.id}/timeline`))).data;
    expect(bossTl.find((e) => e.action === "record.update" && "companyId" in e.changes)!.changes.companyId).toEqual([co1.data.id, co2.data.id]);
  });

  it("删联系人后商机动态里的「移除联系人」：看不到联系人的人拿到 null；删除记录只给批次条数，不给连带明细", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id: repId } = await ownOnly(boss);
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "联系人所在公司", source: "website" }));
    const ct = await j<Created>(await boss.post("/v1/records/contacts", { name: "销售看不到的联系人", companyId: co.data.id, gender: "unknown" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", { name: "有联系人的商机", companyId: co.data.id, source: "website", ownerId: repId }),
    );
    const taskResponse = await boss.post("/v1/records/tasks", { name: "跟进", status: "open", opportunityId: opp.data.id, companyId: co.data.id });
    expect(taskResponse.status, await taskResponse.clone().text()).toBe(201);
    const task = await j<Created>(taskResponse);
    await admin((c) =>
      c.query("INSERT INTO app.opportunity_contacts (tenant_id, opportunity_id, contact_id) SELECT tenant_id, id, $2 FROM app.opportunities WHERE id = $1", [
        opp.data.id,
        ct.data.id,
      ]),
    );
    expect((await boss.del(`/v1/records/contacts/${ct.data.id}`)).status).toBe(200);
    const removed = (tl: Entry[]) => tl.find((e) => e.action === "opportunity.contactRemoved")!;
    expect(removed((await j<{ data: Entry[] }>(await rep.get(`/v1/records/opportunities/${opp.data.id}/timeline`))).data).changes.contactId).toBeNull();
    // 管理员能看联系人表，但联系人已删除——已删的同样不露
    expect(removed((await j<{ data: Entry[] }>(await boss.get(`/v1/records/opportunities/${opp.data.id}/timeline`))).data).changes.contactId).toBeNull();
    // 任务的动态里，连带解除关联只显示动作，不给被删记录的 id
    expect((await boss.del(`/v1/records/opportunities/${opp.data.id}`)).status).toBe(200);
    const taskTl = (await j<{ data: Entry[] }>(await boss.get(`/v1/records/tasks/${task.data.id}/timeline`))).data;
    const detached = taskTl.find((e) => e.action === "task.detached")!;
    expect(detached.changes).toEqual({});
    // 审计里保留完整明细（同批恢复用）
    const raw = await admin((c) =>
      c.query<{ changes: Record<string, unknown> }>("SELECT changes FROM app.audit_log WHERE action = 'task.detached' AND record_id = $1", [task.data.id]),
    );
    expect(raw.rows[0]!.changes).toMatchObject({ via: "opportunities", column: "opportunity_id", from: opp.data.id });
  });
});
