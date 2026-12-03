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
  const buyerLink = buyer().getByRole("link", { name: /赵采购/ });
  const originalUrl = page.url();
  await buyerLink.click();
  const drawer = page.getByRole("dialog", { name: "赵采购" });
  await drawer
    .getByRole("heading", { name: /赵采购/ })
    .first()
    .waitFor();
  assert.equal(page.url(), originalUrl);
  // 抽屉内 Portal 仍在顶层：选项能打开，Esc 先关下拉，不关整层。
  await drawer.getByRole("button", { name: "性别", exact: true }).click();
  await drawer.getByRole("combobox", { name: "性别" }).click();
  await drawer.getByRole("option", { name: "未知", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await drawer.getByRole("option", { name: "未知", exact: true }).waitFor({ state: "detached" });
  assert(await drawer.isVisible());
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "新建联系人" }).click();
  await dialog.getByRole("textbox", { name: "姓名", exact: true }).fill("新采购联系人");
  assert.match(await dialog.getByRole("combobox", { name: "公司名" }).innerText(), /商机联系人浏览器测试公司/);
  await dialog.getByRole("combobox", { name: "性别" }).click();
  await page.getByRole("option", { name: "未知", exact: true }).click();
  await dialog.getByRole("button", { name: "创建", exact: true }).click();
  await available.getByRole("link", { name: /新采购联系人/ }).waitFor();
  assert.equal(page.url(), originalUrl);
  assert.equal(await assigned.getByRole("link", { name: /新采购联系人/ }).count(), 0);

  await page.setViewportSize({ width: 390, height: 844 });
  await buyerLink.click();
  await page.waitForURL(/\/contacts\/[0-9a-f-]{36}$/);
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(errors, []);
  console.log("✓ 商机联系人 Chromium：只能加在职联系人、先选角色、换角色、星标取消和替换、移除取消和确认、桌面抽屉/手机整页、新建不自动加入");
} finally {
  await browser.close();
}
