import { describe, expect, it } from "vitest";
import { admin, as, j, type Client } from "./helpers.ts";

type Row = { data: { id: string; companyId: string; primary: boolean } };
type Err = { error: { code: string; details: { path: string; message: string }[] } };
const create = async (who: Client, object: string, input: Record<string, unknown>) => {
  const result = await who.post(`/v1/records/${object}`, {
    ...(object === "tasks" ? {} : { source: "website" }),
    ...(object === "contacts" ? { gender: "unknown" } : {}),
    ...input,
  });
  expect(result.status).toBe(201);
  return (await j<Row>(result)).data.id;
};

describe("公司关联的 M1 规则", () => {
  it("C-10：并发切换主要联系人后只剩一位；切换前一位会自动取消", async () => {
    const who = await as("a", "admin");
    const companyId = await create(who, "companies", { name: "主要联系人测试" });
    const a = await create(who, "contacts", { name: "原主要联系人", companyId, primary: true });
    const b = await create(who, "contacts", { name: "候选联系人二", companyId });
    const c = await create(who, "contacts", { name: "候选联系人三", companyId });
    const result = await Promise.all([b, c].map((id) => who.patch(`/v1/records/contacts/${id}`, { primary: true })));
    expect(result.map((r) => r.status)).toEqual([200, 200]);
    const flags = await Promise.all([a, b, c].map(async (id) => (await j<Row>(await who.get(`/v1/records/contacts/${id}`))).data.primary));
    expect(flags[0]).toBe(false);
    expect(flags.filter(Boolean)).toHaveLength(1);
  });

  it("K-04 / O-12：联系人不能带着原商机关联换公司；有任务的商机不可改公司，无任务时解除原联系人", async () => {
    const who = await as("a", "admin");
    const src = await create(who, "companies", { name: "原公司" });
    const dest = await create(who, "companies", { name: "目标公司" });
    const person = await create(who, "contacts", { name: "原联系人", companyId: src });
    const opp = await create(who, "opportunities", { name: "测试商机", companyId: src });
    const task = await create(who, "tasks", { name: "待办任务", status: "open", opportunityId: opp });
    await admin((c) =>
      c.query("INSERT INTO app.opportunity_contacts (tenant_id,opportunity_id,contact_id) SELECT tenant_id,id,$2 FROM app.opportunities WHERE id=$1", [
        opp,
        person,
      ]),
    );
    const contact = await who.patch(`/v1/records/contacts/${person}`, { companyId: dest });
    expect(contact.status).toBe(400);
    expect((await j<Err>(contact)).error.details[0]).toMatchObject({ path: "companyId", message: expect.stringContaining("原公司") });
    const oppPath = `/v1/records/opportunities/${opp}`;
    expect((await who.get(`${oppPath}/company-change`)).status).toBe(400);
    expect((await who.patch(oppPath, { companyId: dest })).status).toBe(400);
    expect((await who.del(`/v1/records/tasks/${task}`)).status).toBe(200);
    const preview = await who.get(`${oppPath}/company-change`);
    expect(preview.status).toBe(200);
    expect(await j(preview)).toEqual({ names: ["原联系人"], truncated: false });
    expect((await who.patch(oppPath, { companyId: dest })).status).toBe(200);
    expect((await j<Row>(await who.get(oppPath))).data.companyId).toBe(dest);
    expect((await admin((c) => c.query("SELECT 1 FROM app.opportunity_contacts WHERE opportunity_id=$1 AND contact_id=$2", [opp, person]))).rowCount).toBe(0);
    expect((await who.patch(`/v1/records/contacts/${person}`, { companyId: dest })).status).toBe(200);
  });

  it("中文字段错误说明如何修正；官网只允许完整 HTTP(S) 地址", async () => {
    const who = await as("a", "admin");
    const fail = await who.post("/v1/records/companies", { name: "官网校验", source: "website", website: "not a url", country: "wrong" });
    expect(fail.status).toBe(400);
    expect((await j<Err>(fail)).error.details).toEqual(
      expect.arrayContaining([
        { path: "website", message: expect.stringContaining("完整网址") },
        { path: "country", message: expect.stringContaining("国家代码") },
      ]),
    );
    expect((await who.post("/v1/records/companies", { name: "官网正常", source: "website", website: "https://example.com" })).status).toBe(201);
  });
});
