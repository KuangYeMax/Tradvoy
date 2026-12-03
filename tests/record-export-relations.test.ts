import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { as, j, login, type Client } from "./helpers.ts";

it.each(["contacts", "opportunities"] as const)("%s CSV 不泄露不可读公司；商机金额和币种精确写出", async (object) => {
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
    permissions: { pages: ["*"], capabilities: ["export"], objects: { companies: companyScope, [object]: contactScope } },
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
  const base = "/v1/records/" + object;
  const makeRecord = async (actor: Client, label: string, companyId: string, currency = "USD", amount = 12345.67, stageId?: string) => {
    const fields = object === "contacts" ? { gender: "unknown" } : { currency, amount, expectedCloseAt: "2027-01-13", stageId };
    const r = await actor.post(base, { name: tag + " " + label, companyId, source: "website", ...fields });
    expect(r.status).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  await makeRecord(boss, "可见关联", openId);
  await makeRecord(boss, "隐藏关联", hiddenId, "EUR", 234.56);
  await makeRecord(outside, "异公司联系人", foreignId);
  const deleted = await makeRecord(boss, "已删除", openId);
  expect((await boss.del(base + "/" + deleted)).status).toBe(200);
  let path = base + "/export?q=" + tag;
  if (object === "opportunities") {
    const opt = await j<{ data: { key: string; id: string }[] }>(await boss.get("/v1/options?set=stage"));
    const stage = opt.data.find((o) => o.key === "contact")!.id;
    const qualified = opt.data.find((o) => o.key === "qualification")!.id;
    await makeRecord(boss, "不同阶段", openId, "USD", 100, qualified);
    path += "&filter=" + encodeURIComponent(JSON.stringify({ stageId: stage }));
  }
  expect((await rep.get(path)).status).toBe(403);
  const res = await reader.get(path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${object}.csv"`);
  const csv = await res.text();
  expect(csv).toContain('"companyId"');
  expect(csv).toContain(`"${tag} 可见关联","${openId}"`);
  expect(csv).toContain(`"${tag} 隐藏关联",""`);
  expect(csv).not.toContain(hiddenId);
  expect(csv).not.toContain(foreignId);
  expect(csv).not.toContain("异公司联系人");
  expect(csv).not.toContain("已删除");
  expect(csv).not.toContain(sameName);
  if (object === "opportunities") {
    expect(csv).not.toContain("不同阶段");
    const keys = csv
      .split("\r\n")[0]!
      .split(",")
      .map((x) => x.slice(1, -1));
    const data = (label: string) => {
      const line = csv.split("\r\n").find((r) => r.includes(tag + " " + label))!;
      return Object.fromEntries(line.split(",").map((v, i) => [keys[i], v.slice(1, -1)]));
    };
    expect(data("可见关联")).toMatchObject({ amount: "12345.67", currency: "USD", expectedCloseAt: "2027-01-13" });
    expect(data("隐藏关联")).toMatchObject({ amount: "234.56", currency: "EUR" });
    expect(keys).not.toContain("contacts");
  }
});
