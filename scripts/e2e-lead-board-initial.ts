import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1");
assert(process.env.TV_CHROME);
const path = "/v1/records/leads";
const init = path + "/board-initial";
const browser = await chromium.launch({ executablePath: process.env.TV_CHROME, args: ["--no-sandbox"] });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width === 390 });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD } });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const cards: string[] = [];
      for (let i = 0; i < 24; i++) {
        const r = await page.request.post(new URL(path, base).href, { headers, data: { name: `看板首屏 ${width} ${i}`, source: "website" } });
        assert.equal(r.status(), 201);
        cards.push(((await r.json()) as { data: { id: string } }).data.id);
      }
      const reads: URL[] = [];
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (u.pathname === path || u.pathname.startsWith(path + "/")) reads.push(u);
      });
      const ready = page.waitForResponse((r) => new URL(r.url()).pathname === init);
      await page.goto(new URL("/leads?view=kanban", base).href);
      assert.equal((await ready).status(), 200);
      const last = page.locator(`a[href="/leads/${cards.at(-1)}"]`);
      const oldest = page.locator(`a[href="/leads/${cards[0]}"]`);
      await last.waitFor();
      assert.equal(await oldest.count(), 0);
      assert.deepEqual(
        reads.map((r) => r.pathname),
        [init],
      );
      const firstColumn = last.locator("xpath=ancestor::section[1]");
      assert.equal(await firstColumn.locator("a").count(), 20);
      const more = page.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === path && u.searchParams.get("page") === "2" && u.searchParams.get("pageSize") === "20";
      });
      const button = firstColumn.getByRole("button", { name: /还有 .*条，加载更多/ });
      if (width < 500) await button.tap();
      else await button.press("Enter");
      assert.equal((await more).status(), 200);
      await oldest.waitFor();
      assert.equal(await last.count(), 1);
      assert(reads.every((u) => u.pathname !== path || u.searchParams.get("page") === "2"));
      const legacy = page.waitForResponse((r) => new URL(r.url()).pathname === path + "/groups");
      await page.getByRole("tab", { name: "我负责的", exact: true }).click();
      assert.equal((await legacy).status(), 200);
      await last.waitFor();
      await page.route(
        (url) => url.pathname === init,
        (route) => route.fulfill({ status: 503, json: { error: { code: "INTERNAL", message: "隔离固定失败" } } }),
      );
      const failedInitial = page.waitForResponse((r) => new URL(r.url()).pathname === init);
      const fallback = page.waitForResponse((r) => new URL(r.url()).pathname === path + "/groups" && r.url().includes("scope=team"));
      await page.goto(new URL("/leads?view=kanban", base).href);
      assert.equal((await failedInitial).status(), 503);
      assert.equal((await fallback).status(), 200);
      await last.waitFor();
      console.log(`✓ ${width}px：团队首屏一次请求、按需第 2 页、仅本人和首屏失败均保持原路径`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
