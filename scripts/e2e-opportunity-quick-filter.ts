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
      const source = await page.request.get(new URL("/v1/options?set=stage", base).href, { headers });
      assert.equal(source.status(), 200);
      const proposal = ((await source.json()) as { data: { id: string; key: string }[] }).data.find((o) => o.key === "proposal")!.id;
      const company = await page.request.post(new URL("/v1/records/companies", base).href, {
        headers,
        data: { name: "商机参照公司 " + width, source: "website" },
      });
      assert.equal(company.status(), 201, await company.text());
      const { id: companyId } = (await company.json()).data as { id: string };
      const create = async (label: string, amount: number) => {
        const r = await page.request.post(new URL("/v1/records/opportunities", base).href, {
          headers,
          data: { name: label + " " + width, companyId, amount, currency: "USD", source: "website" },
        });
        assert.equal(r.status(), 201, await r.text());
        return ((await r.json()) as { data: { id: string } }).data.id;
      };
      const included = await create("合成报价商机", 110);
      const excluded = await create("合成新商机", 250);
      const update = await page.request.patch(new URL("/v1/records/opportunities/" + included, base).href, { headers, data: { stageId: proposal } });
      assert.equal(update.status(), 200, await update.text());
      await page.goto(new URL("/opportunities", base).href);
      const boardTab = page.getByRole("tab", { name: "看板", exact: true });
      await boardTab.waitFor();
      assert.equal(await boardTab.getAttribute("aria-selected"), "true");
      const first = page.locator(`a[href="/opportunities/${included}"]`);
      const second = page.locator(`a[href="/opportunities/${excluded}"]`);
      await first.waitFor();
      await second.waitFor();
      const trigger = page.getByRole("button", { name: "筛选", exact: true });
      const input = page.getByRole("textbox", { name: "在商机中筛选…" });
      const open = async () => {
        if (width < 500) await trigger.tap();
        else await page.keyboard.press("/");
        await input.waitFor();
      };
      await open();
      const menu = input.locator('xpath=ancestor::*[@role="menu"][1]');
      const box = (await menu.boundingBox())!;
      assert(box.width <= 250 && box.x >= 0 && box.x + box.width <= width + 1);
      assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["状态", "负责人", "来源"]);
      const status = menu.getByRole("menuitem", { name: "状态", exact: true });
      if (width < 500) await status.tap();
      else await status.press("ArrowRight");
      const applied = page.waitForResponse((res) => {
        const u = new URL(res.url());
        return (
          u.pathname === "/v1/records/opportunities/groups" &&
          (JSON.parse(u.searchParams.get("filter") ?? "{}").stageId as string[] | undefined)?.[0] === proposal
        );
      });
      const radio = page.getByRole("menuitemradio", { name: "方案报价", exact: true });
      await radio.waitFor();
      if (width < 500) await radio.tap();
      else await radio.press("Enter");
      const grouped = await applied;
      assert.equal(grouped.status(), 200, await grouped.text());
      const { data } = (await grouped.json()) as { data: { count: number; value: string; amounts?: { amount: string; currency: string }[] }[] };
      assert(data.some((g) => g.value === proposal && g.count >= 1));
      assert(data.every((g) => g.value === proposal));
      const amount = data[0]?.amounts?.find((entry) => entry.currency === "USD")?.amount;
      assert.equal(Number(amount), width === 1440 ? 110 : 220);
      await second.waitFor({ state: "hidden" });
      if ((await trigger.getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");
      await page.getByRole("tab", { name: "列表", exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get("view") === "list");
      const filters = () => JSON.parse(new URL(page.url()).searchParams.get("f") ?? "{}");
      assert.deepEqual(filters(), { stageId: [proposal] });
      await first.waitFor();
      await second.waitFor({ state: "hidden" });

      await open();
      await input.fill("合成报价商机");
      await input.press("Enter");
      await page.waitForURL((url) => url.searchParams.get("q") === "合成报价商机");
      await input.waitFor({ state: "hidden" });
      assert.deepEqual(filters(), { stageId: [proposal] });
      await open();
      await page.getByRole("menuitem", { name: "清除筛选", exact: true }).click();
      await page.waitForURL((url) => !url.searchParams.get("f") && !url.searchParams.get("q"));
      await first.waitFor();
      await second.waitFor();
      await page.getByRole("button", { name: "高级筛选", exact: true }).click();
      await page.getByRole("button", { name: "应用", exact: true }).waitFor();
      console.log(`✓ 商机普通筛选 ${width}px：看板即选即用、列表保留条件、关键词组合和清除、高级筛选保留`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
