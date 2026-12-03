// #4：在本地隔离演示库用真实浏览器检查金额、批量确认、动态、不可见详情和任务徽标。
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert(["127.0.0.1", "localhost"].includes(base.hostname), "只允许对隔离的本地演示库运行");
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请指定 Chromium 路径 TV_CHROME");
const browser = await chromium.launch({ executablePath });
const go = (page: Page, path: string) => page.goto(new URL(path, base).href);
const signIn = async (page: Page, tenant: "a" | "b") => {
  await go(page, "/login");
  await page.locator('input[name="identifier"]').fill(`admin.${tenant}@tradvoy.local`);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname !== "/login");
};
try {
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await signIn(page, "a");
  const me = (await (await page.request.get(new URL("/v1/auth/me", base).href)).json()) as { tenant: { id: string } };
  const headers = { "x-tenant-id": me.tenant.id };
  const create = async (object: string, data: Record<string, unknown>) => {
    const r = await page.request.post(new URL(`/v1/records/${object}`, base).href, { headers, data });
    assert.equal(r.status(), 201, await r.text());
    return ((await r.json()) as { data: { id: string; stageId?: string } }).data;
  };
  const from = await create("companies", { name: "北岸原客户", source: "website" });
  const to = await create("companies", { name: "南岸新客户", source: "website" });
  const first = await create("opportunities", { name: "批量核对商机甲", companyId: from.id, source: "website" });
  const second = await create("opportunities", { name: "批量核对商机乙", companyId: from.id, source: "website" });
  const dealPath = `/opportunities/${first.id}`;
  const apiDealPath = `/v1/records${dealPath}`;
  const stage = async () =>
    ((await (await page.request.get(new URL(apiDealPath, base).href, { headers })).json()) as { data: { stageId: string } }).data.stageId;
  const amount = "金额必须是大于或等于 0 的数字。";
  await go(page, "/opportunities?view=list");
  await page.getByRole("button", { name: "新建商机" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("spinbutton", { name: "金额" }).fill("-5");
  await dialog.getByRole("button", { name: "创建" }).click();
  await dialog.getByText(amount, { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "取消" }).click();

  await go(page, "/opportunities?view=list&bulk=1&q=" + encodeURIComponent("批量核对商机"));
  await page.getByRole("checkbox", { name: "批量核对商机甲" }).check();
  await page.getByRole("checkbox", { name: "批量核对商机乙" }).check();
  const selectStage = async () => {
    await page.getByRole("button", { name: /改阶段/ }).click();
    await page.getByRole("menuitem", { name: "方案报价", exact: true }).click();
    await dialog.getByText("将选中的 2 条商机改为「方案报价」？", { exact: true }).waitFor();
  };
  await selectStage();
  assert.equal(await stage(), first.stageId);
  await dialog.getByRole("button", { name: "取消" }).click();
  assert.equal(await stage(), first.stageId);
  await selectStage();
  const bulkResponse = page.waitForResponse((r) => r.url().endsWith("/v1/records/opportunities/bulk"));
  await dialog.getByRole("button", { name: "确定" }).click();
  assert.equal((await bulkResponse).status(), 200);
  assert.notEqual(await stage(), first.stageId);
  const secondDetail = await page.request.get(new URL(`/v1/records/opportunities/${second.id}`, base).href, { headers });
  assert.equal((await secondDetail.json()).data.stageId, await stage());

  const moved = await page.request.patch(new URL(apiDealPath, base).href, { headers, data: { companyId: to.id } });
  assert.equal(moved.status(), 200, await moved.text());
  await create("tasks", { name: "商机的一条任务", companyId: to.id, opportunityId: first.id, status: "open" });
  await go(page, dealPath);
  await page.getByText("北岸原客户 → 南岸新客户", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /^任务\s*1$/ }).waitFor();

  const b = await browser.newPage({ locale: "zh-CN" });
  b.on("pageerror", (e) => errors.push(e));
  await signIn(b, "b");
  await go(b, dealPath);
  await b.getByRole("heading", { name: "记录不存在或无权查看" }).waitFor();
  await b.getByRole("link", { name: "返回列表" }).click();
  await b.waitForURL((u) => u.pathname === "/opportunities");
  assert.deepEqual(errors, []);
  console.log("✓ 真 Chromium：负金额提示、批量选择/取消/确定、动态新旧公司、真实任务数、不可见详情安全返回");
} finally {
  await browser.close();
}
