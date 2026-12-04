import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测试隔离服务");
const path = "/v1/records/leads";
const browser = await chromium.launch({ executablePath: process.env.TV_CHROME, args: ["--no-sandbox"] });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width < 500 });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const options = await page.request.get(new URL("/v1/options?set=leadStatus", base).href, { headers });
      assert.equal(options.status(), 200);
      const { data } = (await options.json()) as { data: { id: string; key: string; label: string }[] };
      const stage = (key: string) => {
        const found = data.find((row) => row.key === key);
        assert(found, key);
        return found;
      };
      const working = stage("working");
      const empty = stage("converted");
      const add = async (name: string) => {
        const r = await page.request.post(new URL(path, base).href, { headers, data: { name, source: "website" } });
        assert.equal(r.status(), 201);
        return ((await r.json()) as { data: { id: string } }).data.id;
      };
      const nearby = await add("相邻合成卡 " + width);
      const broken = await add("重试恢复卡 " + width);
      const moved = await page.request.patch(new URL(path + "/" + broken, base).href, { headers, data: { statusId: working.id } });
      assert.equal(moved.status(), 200, await moved.text());

      let fail = true;
      let failures = 0;
      await page.route(
        (u) => {
          if (u.pathname !== path) return false;
          return JSON.parse(u.searchParams.get("filter") ?? "{}").statusId === working.id;
        },
        async (route) => {
          if (!fail) return route.continue();
          failures++;
          return route.fulfill({ status: 503, json: { error: { code: "INTERNAL", message: "隔离浏览器固定失败" } } });
        },
      );

      await page.goto(new URL("/leads?view=kanban&scope=mine", base).href);
      const failed = page.getByRole("region", { name: "跟进中", exact: true });
      const vacant = page.getByRole("region", { name: /已转化/ });
      assert.notEqual(working.id, empty.id);
      await page.locator(`a[href="/leads/${nearby}"]`).waitFor();
      await vacant.getByText("没有记录", { exact: true }).waitFor();
      await failed.getByRole("alert").getByText("这一列加载失败").waitFor();
      assert(failures > 0);
      assert.equal(await failed.getByText("没有记录", { exact: true }).count(), 0);
      fail = false;
      const retry = failed.getByRole("button", { name: "重试", exact: true });
      if (width < 500) await retry.tap();
      else await retry.press("Enter");
      await failed.locator(`a[href="/leads/${broken}"]`).waitFor();
      await failed.getByRole("alert").waitFor({ state: "hidden" });
      assert.equal(await page.locator(`a[href="/leads/${nearby}"]`).count(), 1);
      console.log(`✓ ${width}px：失败、空列和相邻卡各自显示，失败列可独立重试`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
