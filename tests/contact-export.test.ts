import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { as, j, login, type Client } from "./helpers.ts";

it("联系人 CSV 不泄露无权查看的公司编号，即使联系人本身可读", async () => {
  const boss = await as("a", "admin");
  const rep = await as("a", "sales-representative");
  const outside = await as("b", "admin");
  const tag = randomUUID().slice(0, 8);
  const email = `export.contact.${tag}@example.com`;
  const password = "Export#20260";
  const companyScope = { view: "own", create: true, edit: "own", delete: "none" };
  const contactScope = { view: "all", create: false, edit: "none", delete: "none" };
  const role = await boss.post("/v1/roles", {
    key: `export-${tag}`,
    name: `导出联系人 ${tag}`,
    permissions: { pages: ["*"], capabilities: ["export"], objects: { companies: companyScope, contacts: contactScope } },
  });
  expect(role.status).toBe(201);
  const { id: roleId } = await j<{ id: string }>(role);
  const member = await boss.post("/v1/members", { name: "联系人导出测试", email, password, roleId });
  expect(member.status).toBe(201);
  const reader = await login(email, password);
  const makeCompany = async (actor: Client, name: string) => {
    const r = await actor.post("/v1/records/companies", { name, source: "website" });
    expect(r.status).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const sameName = "关联公司字段测试 " + tag;
  const openId = await makeCompany(reader, sameName + " 可见");
  const hiddenId = await makeCompany(boss, sameName + " 不可见");
  const foreignId = await makeCompany(outside, sameName + " 异公司");
  const makeContact = async (actor: Client, label: string, companyId: string) => {
    const r = await actor.post("/v1/records/contacts", { name: tag + " " + label, companyId, gender: "unknown", source: "website" });
    expect(r.status).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  await makeContact(boss, "可见关联", openId);
  await makeContact(boss, "隐藏关联", hiddenId);
  await makeContact(outside, "异公司联系人", foreignId);
  const deleted = await makeContact(boss, "已删除", openId);
  expect((await boss.del("/v1/records/contacts/" + deleted)).status).toBe(200);
  const path = "/v1/records/contacts/export?q=" + tag;
  expect((await rep.get(path)).status).toBe(403);
  const res = await reader.get(path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-disposition")).toBe('attachment; filename="contacts.csv"');
  const csv = await res.text();
  expect(csv).toContain('"companyId"');
  expect(csv).toContain(`"${tag} 可见关联","${openId}"`);
  expect(csv).toContain(`"${tag} 隐藏关联",""`);
  expect(csv).not.toContain(hiddenId);
  expect(csv).not.toContain(foreignId);
  expect(csv).not.toContain("异公司联系人");
  expect(csv).not.toContain("已删除");
  expect(csv).not.toContain(sameName);
});
