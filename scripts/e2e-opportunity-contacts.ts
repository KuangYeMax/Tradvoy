// O-11：只在隔离的本地演示库运行，真实 Chromium 操作商机详情，而不是模拟 React 或 API。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://localhost:8817");
assert(["localhost", "127.0.0.1"].includes(base.hostname), "请使用隔离的本地演示库");
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请用 TV_CHROME 指定 Chromium");
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto(new URL("/login", base).href);
  await page.locator('input[name="identifier"]').fill("admin.a@tradvoy.local");
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login");

  const me = await (await page.request.get(new URL("/v1/auth/me", base).href)).json();
  const headers = { "x-tenant-id": me.tenant.id as string };
  const create = async (object: string, data: Record<string, unknown>) => {
    const r = await page.request.post(new URL(`/v1/records/${object}`, base).href, { data: { source: "website", ...data }, headers });
    assert.equal(r.status(), 201, await r.text());
    return ((await r.json()) as { data: { id: string } }).data.id;
  };
  const companyId = await create("companies", { name: "商机联系人浏览器测试公司" });
  const opportunityId = await create("opportunities", { name: "商机联系人浏览器测试", companyId });
  await create("contacts", { name: "赵采购", companyId, gender: "unknown", primary: true, jobTitle: "采购经理", email: "buyer@example.test" });
  await create("contacts", { name: "李工程", companyId, gender: "unknown" });
  await create("contacts", { name: "已离职同事", companyId, gender: "unknown", employed: false });

  await page.goto(new URL(`/opportunities/${opportunityId}`, base).href);
  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  const available = page.locator("section", { has: page.getByRole("heading", { name: "公司的其他在职联系人" }) });
  const assigned = page.locator("section", { has: page.getByRole("heading", { name: "参与此商机的人" }) });
  const buyer = () => available.getByRole("listitem").filter({ hasText: "赵采购" });
  const engineer = () => available.getByRole("listitem").filter({ hasText: "李工程" });
  await buyer()
    .getByText(/采购经理.*buyer@example.test/)
    .waitFor();
  assert.equal(await available.getByText("已离职同事").count(), 0);

  const dialog = page.getByRole("dialog");
  await buyer().getByRole("button", { name: "加入商机" }).click();
  assert(await dialog.getByRole("button", { name: "确定" }).isDisabled());
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "决策人", exact: true }).click();
  await dialog.getByRole("button", { name: "确定" }).click();
  await assigned.getByRole("link", { name: /赵采购/ }).waitFor();
  await buyer().waitFor({ state: "detached" });

  const role = assigned.getByRole("combobox", { name: "赵采购 的商机角色" });
  assert.match(await role.innerText(), /决策人/);
  await role.click();
  await page.getByRole("option", { name: "内部支持者", exact: true }).click();
  await role.getByText("内部支持者").waitFor();

  const star = engineer().getByRole("button", { name: "将「李工程」设为主要联系人" });
  await star.click();
  await dialog.getByRole("button", { name: "取消" }).click();
  await assigned.getByRole("button", { name: "取消「赵采购」的主要联系人标记" }).waitFor();
  await star.click();
  await dialog.getByRole("button", { name: "确定" }).click();
  await engineer().getByRole("button", { name: "取消「李工程」的主要联系人标记" }).waitFor();
  await assigned.getByRole("button", { name: "将「赵采购」设为主要联系人" }).waitFor();
  assert.match(await role.innerText(), /内部支持者/);

  await assigned.getByRole("button", { name: "移除", exact: true }).click();
  await dialog.getByRole("button", { name: "取消" }).click();
  await assigned.getByRole("link", { name: /赵采购/ }).waitFor();
  await assigned.getByRole("button", { name: "移除", exact: true }).click();
  await dialog.getByRole("button", { name: "确定" }).click();
  await assigned.getByText("暂无联系人").waitFor();
  await buyer()
    .getByRole("link", { name: /赵采购/ })
    .click();
  await page.waitForURL(/\/contacts\/[0-9a-f-]{36}$/);
  assert.deepEqual(errors, []);
  console.log("✓ 商机联系人 Chromium：只能加在职联系人、先选角色、换角色、星标取消和替换、移除取消和确认、联系人详情导航");
} finally {
  await browser.close();
}
