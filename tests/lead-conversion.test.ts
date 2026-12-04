import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly, type Client } from "./helpers.ts";

const api = "/v1/records";
const leadPath = api + "/leads";
type Entry = { data: Record<string, unknown> & { id: string } };
type Conversion = { data: { id: string; companyId: string; contactId: string; opportunityId: string | null; statusId: string; convertedAt: string } };
const convert = (who: Client, id: string, input: Record<string, unknown>) => who.post(`${leadPath}/${id}/convert`, input);
async function record(who: Client, object: string, input: Record<string, unknown>) {
  const created = await who.post(`${api}/${object}`, input);
  expect(created.status).toBe(201);
  return (await j<Entry>(created)).data;
}
async function read(who: Client, object: string, id: string) {
  const result = await who.get(`${api}/${object}/${id}`);
  expect(result.status).toBe(200);
  return (await j<Entry>(result)).data;
}
async function option(who: Client, set: string, key: string) {
  const result = await who.get(`/v1/options?set=${set}`);
  expect(result.status).toBe(200);
  return (await j<{ data: { id: string; key: string }[] }>(result)).data.find((o) => o.key === key)!.id;
}
async function lead(who: Client, company?: string) {
  const tag = randomUUID();
  return record(who, "leads", {
    name: "转化人 " + tag,
    company: company ?? "转化公司 " + tag,
    source: "website",
    email: `conversion-${tag}@conversion-fixture.example`,
    phone: "+1 202 555 0182",
    companyDescription: "演示公司资料",
  });
}

describe("线索一次性转化", () => {
  it("复制允许字段、写回实际去向、在一个事务内重挂任务；并发只成功一次", async () => {
    const boss = await as("a", "admin");
    const row = await lead(boss);
    const task = await record(boss, "tasks", { name: "以前绑定线索的任务", status: "open", leadId: row.id });
    const input = { createOpportunity: true, opportunity: { amount: "13.75", currency: "EUR", expectedCloseAt: "2027-01-03" } };
    const responses = await Promise.all([convert(boss, row.id, input), convert(boss, row.id, input)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const { data } = await j<Conversion>(responses.find((r) => r.status === 200)!);
    expect(data.statusId).toBe(await option(boss, "leadStatus", "converted"));
    expect(data.convertedAt).toMatch(/Z$/);
    expect(data.opportunityId).not.toBeNull();
    expect(await read(boss, "companies", data.companyId)).toMatchObject({
      name: row.company,
      description: "演示公司资料",
      statusId: await option(boss, "companyStatus", "qualified"),
    });
    expect(await read(boss, "contacts", data.contactId)).toMatchObject({
      name: row.name,
      phone: row.phone,
      email: row.email,
      companyId: data.companyId,
      employed: true,
    });
    expect(await read(boss, "opportunities", data.opportunityId!)).toMatchObject({
      name: row.company,
      stageId: await option(boss, "stage", "qualification"),
      companyId: data.companyId,
      amount: "13.75",
      currency: "EUR",
      expectedCloseAt: "2027-01-03",
    });
    expect(await read(boss, "tasks", task.id)).toMatchObject({
      leadId: row.id,
      companyId: data.companyId,
      opportunityId: data.opportunityId,
      ownerId: task.ownerId,
      name: task.name,
    });
    const leadAfter = await read(boss, "leads", row.id);
    const locked = await boss.get(`${leadPath}/${row.id}`);
    expect(await j(locked)).toMatchObject({ editable: false, leadConversion: { execute: false } });
    expect(leadAfter).toMatchObject({ convertedCompanyId: data.companyId, convertedContactId: data.contactId, convertedOpportunityId: data.opportunityId });
    expect((await boss.patch(`${leadPath}/${row.id}`, { name: "禁止改名" })).status).toBe(409);
    const links = await admin((db) => db.query("SELECT contact_id FROM app.opportunity_contacts WHERE opportunity_id = $1", [data.opportunityId]));
    expect(links.rows).toEqual([{ contact_id: data.contactId }]);
    const limited = await ownOnly(boss, { leads: { view: "all", create: false, edit: "none", delete: "none" } });
    expect(await read(limited.who, "leads", row.id)).toMatchObject({ convertedCompanyId: null, convertedContactId: null, convertedOpportunityId: null });
    const response = await limited.who.get(`${leadPath}/${row.id}/timeline`);
    expect(response.status).toBe(200);
    const timeline = await j<{ data: { action: string; recordLabels: unknown; changes: unknown }[] }>(response);
    expect(timeline.data.find((event) => event.action === "lead.convert")).toMatchObject({
      changes: { convertedCompanyId: [null, null], convertedContactId: [null, null], convertedOpportunityId: [null, null] },
      recordLabels: {},
    });
  });

  it("已有记录默认保留、显式逐字段覆盖；错误联系人的场景整笔回滚", async () => {
    const boss = await as("a", "admin");
    const outsider = await as("b", "admin");
    const row = await lead(boss);
    const company = await record(boss, "companies", { name: "旧名称", source: "website", description: "不会被覆盖" });
    const contact = await record(boss, "contacts", { companyId: company.id, name: "原联系人名", gender: "unknown" });
    const otherCompany = await record(outsider, "companies", { name: "其他租户", source: "website" });
    const foreign = await record(outsider, "contacts", { companyId: otherCompany.id, name: "外部租户联系人", gender: "unknown" });
    const attempt = await convert(boss, row.id, { contactId: foreign.id });
    expect(attempt.status).toBe(404);
    const aborted = await admin((db) => db.query("SELECT id FROM app.companies WHERE name = $1 AND deleted_at IS NULL", [row.company]));
    expect(aborted.rows).toEqual([]);
    expect((await read(boss, "leads", row.id)).convertedAt).toBeNull();
    const limited = await ownOnly(boss);
    expect((await convert(limited.who, row.id, { companyId: company.id })).status).toBe(404);
    const viewer = await ownOnly(boss, { leads: { view: "all", create: false, edit: "none", delete: "none" } });
    const before = await viewer.who.get(`${leadPath}/${row.id}`);
    expect(before.status).toBe(200);
    expect(await j(before)).toMatchObject({ leadConversion: { execute: false } });
    expect((await convert(viewer.who, row.id, { companyId: company.id })).status).toBe(403);
    const wrongCompany = await record(boss, "companies", { name: "同公司权限内但非所选公司", source: "website" });
    const wrong = await convert(boss, row.id, { companyId: wrongCompany.id, contactId: contact.id });
    expect(wrong.status).not.toBe(200);
    expect((await read(boss, "leads", row.id)).convertedAt).toBeNull();
    expect(await read(boss, "companies", wrongCompany.id)).toMatchObject({ description: null });
    const result = await convert(boss, row.id, {
      companyId: company.id,
      company: { name: "特意新名称" },
      overwriteCompanyFields: ["name"],
      contactId: contact.id,
      contact: { name: "不覆盖已有联系人" },
    });
    expect(result.status).toBe(200);
    expect((await j<Conversion>(result)).data).toMatchObject({ companyId: company.id, contactId: contact.id, opportunityId: null });
    expect(await read(boss, "companies", company.id)).toMatchObject({ name: "特意新名称", description: "不会被覆盖" });
    expect(await read(boss, "contacts", contact.id)).toMatchObject({ name: "原联系人名", companyId: company.id, email: row.email });
  });
  it("预览只返回同租户、可见并且有匹配依据的公司和联系人", async () => {
    const owner = await as("a", "admin");
    const outsider = await as("b", "admin");
    const info = await lead(owner);
    const equivalentName = String(info.company).replace(" ", "。 ") + "，";
    const co = await record(owner, "companies", { name: equivalentName, source: "website" });
    const person = await record(owner, "contacts", { companyId: co.id, name: info.name, gender: "unknown", email: info.email });
    const foreignCompany = await record(outsider, "companies", { name: info.company, source: "website" });
    await record(outsider, "contacts", { companyId: foreignCompany.id, name: info.name, gender: "unknown", email: info.email });
    const res = await owner.get(`${leadPath}/${info.id}/conversion-preview`);
    expect(res.status).toBe(200);
    const preview = await j<{ companies: { id: string }[]; contacts: { id: string; companyId: string }[] }>(res);
    expect(preview.companies).toEqual([{ id: co.id, name: equivalentName }]);
    expect(preview.contacts).toContainEqual(expect.objectContaining({ id: person.id, companyId: co.id }));
    expect(preview.contacts.every((candidate) => candidate.companyId !== foreignCompany.id)).toBe(true);
    expect((await outsider.get(`${leadPath}/${info.id}/conversion-preview`)).status).toBe(404);
    expect((await owner.patch(`${api}/companies/${co.id}`, { name: "改名后应移出建议 " + randomUUID() })).status).toBe(200);
    const current = await j<{ companies: { id: string }[] }>(await owner.get(`${leadPath}/${info.id}/conversion-preview`));
    expect(current.companies.some((candidate) => candidate.id === co.id)).toBe(false);
    expect((await owner.del(`${api}/contacts/${person.id}`)).status).toBe(200);
    const removed = await j<{ contacts: { id: string }[] }>(await owner.get(`${leadPath}/${info.id}/conversion-preview`));
    expect(removed.contacts.some((candidate) => candidate.id === person.id)).toBe(false);
  });
  it("公司建议保留双向名称和域名匹配，特殊符号按字面量比较", async () => {
    const owner = await as("a", "admin");
    const outsider = await as("b", "admin");
    const tag = randomUUID().slice(0, 8);
    const reverse = await record(owner, "companies", { name: "反向" + tag, source: "website" });
    const forward = await record(owner, "companies", { name: "前缀 最末" + tag + " 后缀", source: "website" });
    const literal = await record(owner, "companies", { name: "标记%_" + tag, source: "website" });
    const near = await record(owner, "companies", { name: "标记YX" + tag, source: "website" });
    const website = await record(owner, "companies", { name: "无关网站名" + tag, website: "https://" + tag + ".conversion-only.example", source: "website" });
    const hidden = await record(outsider, "companies", { name: "标记%_" + tag, website: "https://" + tag + ".conversion-only.example", source: "website" });
    const suggested = async (company: string, domain = "no-preview-hits.example") => {
      const first = await record(owner, "leads", { name: "配置预览名称", company, email: "test@" + domain, source: "website" });
      const response = await owner.get(`${leadPath}/${first.id}/conversion-preview`);
      expect(response.status).toBe(200);
      return (await j<{ companies: { id: string }[] }>(response)).companies.map((c) => c.id);
    };
    expect(await suggested("向前缀反向" + tag + "预览后缀")).toContain(reverse.id);
    expect(await suggested("长".repeat(45) + "反向" + tag + "后缀")).toContain(reverse.id);
    expect(await suggested("最末。" + String.fromCharCode(160) + tag)).toContain(forward.id);
    const ids = await suggested("标记%_" + tag, tag + ".conversion-only.example");
    expect(ids).toEqual(expect.arrayContaining([literal.id, website.id]));
    expect(ids).not.toContain(near.id);
    expect(ids).not.toContain(hidden.id);
  });
});
