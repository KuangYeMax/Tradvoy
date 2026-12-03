// 仅测试已经初始化的隔离本地演示库；真实 Chromium 和 API，不模拟权限响应。
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert(["localhost", "127.0.0.1"].includes(base.hostname), "只允许隔离本地环境");
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请指定 Chromium");
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
async function login(page: Page, identifier: string) {
  await page.goto(new URL("/login", base).href);
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login");
  const me = (await (await page.request.get(new URL("/v1/auth/me", base).href)).json()) as { tenant: { id: string } };
  return { "x-tenant-id": me.tenant.id };
}
try {
  const owner = await browser.newPage({ locale: "zh-CN" });
  const headers = await login(owner, "admin.a@tradvoy.local");
  const write = async (name: string, state: Record<string, unknown>) => {
    const r = await owner.request.post(new URL("/v1/views", base).href, { headers, data: { object: "leads", name, state, visibility: "company" } });
    assert.equal(r.status(), 201, await r.text());
    return ((await r.json()) as { data: { id: string } }).data.id;
  };
  await write("需要授权的视图", { mode: "list", q: "仅创建人保留的关键词", filter: { source: ["website"] } });
  const safe = await write("正常保存视图", { mode: "list", filter: { source: ["website"] }, cols: ["name"] });
  for (const width of [1440, 390]) {
    const viewer = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    await login(viewer, "manager.a@tradvoy.local");
    try {
      const start = new URL("/leads?q=baseline-filter", base);
      await viewer.goto(start.href);
      const control = viewer.getByRole("button", { name: "已保存视图" });
      await control.click();
      await viewer.getByRole("button", { name: /需要授权的视图 · 受限/ }).click();
      await viewer.getByText("此视图包含你无权使用的配置，已保留当前筛选。").waitFor();
      assert.equal(viewer.url(), start.href);

      const applied = viewer.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === "/v1/records/leads" && u.searchParams.get("filter")?.includes("website") === true;
      });
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).click();
      assert.equal((await applied).status(), 200);
      const active = new URL(viewer.url());
      assert.equal(active.searchParams.has("q"), false);
      assert.equal(active.searchParams.get("cols"), "name");
      assert.deepEqual(JSON.parse(active.searchParams.get("f")!), { source: ["website"] });

      await control.click();
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).waitFor();
      const changed = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "private" } });
      assert.equal(changed.status(), 200);
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).click();
      await viewer.getByText("视图已变更或不可用，已保留当前筛选。").waitFor();
      assert.equal(viewer.url(), active.href);
      const restored = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "company" } });
      assert.equal(restored.status(), 200);
      console.log(`✓ ${width}px：受限不应用，正常视图应用完整过滤，陈旧共享重新校验`);
    } finally {
      await viewer.close();
    }
  }
} finally {
  await browser.close();
}
