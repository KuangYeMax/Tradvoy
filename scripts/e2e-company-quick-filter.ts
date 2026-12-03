import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本机服务");
const executablePath = process.env.TV_CHROME;
assert(executablePath);
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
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
      const options = await page.request.get(new URL("/v1/options?set=companyStatus", base).href, { headers });
      assert.equal(options.status(), 200);
      const { data: statuses } = (await options.json()) as { data: { id: string; key: string }[] };
      const qualified = statuses.find((o) => o.key === "qualified")!.id;
      const people = await page.request.get(new URL("/v1/members/options?q=销售A&status=active", base).href, { headers });
      assert.equal(people.status(), 200);
      const rep = ((await people.json()) as { data: { id: string; name: string }[] }).data.find((m) => m.name === "销售A")!;
      assert(rep);
      const create = async (name: string, source: string, ownerId?: string) => {
        const r = await page.request.post(new URL("/v1/records/companies", base).href, { headers, data: { name, source, ownerId } });
        assert.equal(r.status(), 201, await r.text());
        return ((await r.json()) as { data: { id: string } }).data.id;
      };
      const kept = await create("柏岭工程 " + width, "website", rep.id);
      const omitted = await create("竹海工程 " + width, "exhibition");
      const update = await page.request.patch(new URL("/v1/records/companies/" + kept, base).href, { headers, data: { statusId: qualified } });
      assert.equal(update.status(), 200, await update.text());
      await page.goto(new URL("/companies", base).href);
      const keepRow = page.locator(`a[href="/companies/${kept}"]`);
      const hideRow = page.locator(`a[href="/companies/${omitted}"]`);
      await keepRow.waitFor();
      await hideRow.waitFor();
      const trigger = page.getByRole("button", { name: "筛选", exact: true });
      const open = async () => {
        if (width < 500) await trigger.tap();
        else await trigger.click();
        await page.getByRole("textbox", { name: "在公司中筛选…" }).waitFor();
      };
      const filters = (url: URL): Record<string, string[]> => JSON.parse(url.searchParams.get("f") ?? "{}");
      const selected = (key: string, id: string) => page.waitForURL((url) => filters(url)[key]?.includes(id) ?? false);
      await page.keyboard.press("/");
      const input = page.getByRole("textbox", { name: "在公司中筛选…" });
      await input.waitFor();
      const menu = input.locator('xpath=ancestor::*[@role="menu"][1]');
      const menuBox = (await menu.boundingBox())!;
      assert(menuBox.width <= 250);
      assert(menuBox.x >= 0 && menuBox.x + menuBox.width <= width + 1);
      assert.equal(await menu.getByText("应用", { exact: true }).count(), 0);
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "在公司中筛选…");

      const choose = async (label: string, value: string, key: string, id: string) => {
        if (width < 500) await page.getByRole("menuitem", { name: label, exact: true }).tap();
        else {
          const section = page.getByRole("menuitem", { name: label, exact: true });
          await section.focus();
          await page.keyboard.press("ArrowRight");
        }
        const row = page.getByRole("menuitemradio", { name: value, exact: true });
        const done = selected(key, id);
        if (width < 500) await row.tap();
        else await row.press("Enter");
        await done;
        if ((await trigger.getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");
      };
      await choose("状态", "已确认意向", "statusId", qualified);
      await hideRow.waitFor({ state: "hidden" });
      await open();
      await choose("来源", "官网", "source", "website");
      assert.equal(filters(new URL(page.url())).statusId?.[0], qualified);
      await open();
      await page.getByRole("menuitem", { name: "负责人", exact: true }).click();
      const ownerInput = page.getByRole("textbox", { name: "搜索同事…" });
      const search = page.waitForResponse((resp) => {
        const url = new URL(resp.url());
        return url.pathname === "/v1/members/options" && url.searchParams.get("q") === "销售A" && url.searchParams.get("limit") === "30";
      });
      await ownerInput.fill("销售A");
      assert.equal((await search).status(), 200);
      await page.getByRole("menuitemradio", { name: "销售A", exact: true }).click();
      await selected("ownerId", rep.id);
      if ((await trigger.getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");

      await open();
      await input.dispatchEvent("compositionstart");
      await input.fill("未确认候选");
      await page.getByRole("heading", { name: /^公司/ }).click();
      await input.waitFor({ state: "hidden" });
      await open();
      assert.equal(await input.inputValue(), "");
      await input.fill("柏岭");
      await page.waitForURL((url) => url.searchParams.get("q") === "柏岭");

      await input.dispatchEvent("compositionstart");
      await input.fill("工程");
      await page.waitForTimeout(360);
      assert.equal(new URL(page.url()).searchParams.get("q"), "柏岭");
      await input.dispatchEvent("compositionend");
      await page.waitForURL((url) => url.searchParams.get("q") === "工程");
      await page.keyboard.press("Escape");
      await input.waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "筛选");
      await open();
      await page.getByRole("menuitem", { name: "清除筛选", exact: true }).click();
      await page.waitForURL((url) => !url.searchParams.get("q") && !url.searchParams.get("f"));
      await keepRow.waitFor();
      await hideRow.waitFor();

      await page.getByRole("button", { name: "高级筛选", exact: true }).click();
      await page.getByRole("button", { name: "应用", exact: true }).waitFor();
      console.log(`✓ 公司普通筛选 ${width}px：键盘或触屏、即时多维筛选、负责人检索、合成输入、清除，高级筛选保留`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
