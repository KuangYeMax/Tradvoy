import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本地服务");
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
      const create = async (object: string, data: Record<string, unknown>) => {
        const result = await page.request.post(new URL(`/v1/records/${object}`, base).href, { headers, data });
        assert.equal(result.status(), 201, await result.text());
        return ((await result.json()) as { data: { id: string } }).data.id;
      };
      const company = await create("companies", { name: "组合金额公司 " + width, source: "website", annualRevenue: "1250", currency: "USD" });
      const lead = await create("leads", { name: "组合金额线索 " + width, source: "website", annualRevenue: "1250", currency: "USD" });
      const deal = await create("opportunities", { name: "组合金额商机 " + width, companyId: company, source: "website", amount: "1250", currency: "USD" });
      for (const [object, id, field] of [
        ["companies", company, "annualRevenue"],
        ["leads", lead, "annualRevenue"],
        ["opportunities", deal, "amount"],
      ] as const) {
        const path = `/v1/records/${object}/${id}`;
        const read = async () => (await (await page.request.get(new URL(path, base).href, { headers })).json()).data as Record<string, unknown>;
        await page.goto(new URL(`/${object}/${id}`, base).href);
        const trigger = page.locator("[data-edit-trigger]").filter({ hasText: /1,250/ }).first();
        const editor = page.getByRole("dialog").filter({ has: page.locator("input[inputmode=decimal]") });
        const input = editor.locator("input[inputmode=decimal]");
        const open = async () => {
          if (width === 390) await trigger.tap();
          else await trigger.click();
          await input.waitFor();
          assert(await input.evaluate((el) => el.ownerDocument.activeElement === el));
        };
        await open();
        await input.fill("99");
        await input.press("Escape");
        await editor.waitFor({ state: "hidden" });
        assert.equal(Number((await read())[field]), 1250);
        await open();
        if (object === "opportunities") {
          await input.fill("-12.3");
          await input.press("Enter");
          await editor.getByRole("alert").getByText("请输入有效金额。").waitFor();
          assert.equal(Number((await read())[field]), 1250);
        }
        await editor.getByRole("combobox", { name: "币种", exact: true }).click();
        await page.getByRole("option", { name: "EUR", exact: true }).click();
        await input.fill("1288.50");
        const patched = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === path);
        await input.press("Enter");
        const result = await patched;
        assert.equal(result.status(), 200, await result.text());
        assert.deepEqual(result.request().postDataJSON(), { [field]: "1288.5", currency: "EUR" });
        await editor.waitFor({ state: "hidden" });
        const saved = await read();
        assert.equal(saved.currency, "EUR");
        assert.equal(Number(saved[field]), 1288.5);
        console.log(`✓ ${object} ${width}px：金额初始焦点、Esc 不写、币种金额单个请求、实际数据回读`);
      }
      const linked = await create("contacts", { name: "关联公司金额 " + width, companyId: company, gender: "unknown" });
      await page.goto(new URL(`/contacts/${linked}`, base).href);
      const revenue = page.locator("[data-edit-trigger]").filter({ hasText: /1,289/ }).first();
      if (width === 390) await revenue.tap();
      else await revenue.click();
      const amount = page.getByRole("dialog").locator("input[inputmode=decimal]");
      await amount.fill("1400.25");
      const response = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/v1/records/companies/${company}`);
      await amount.press("Enter");
      assert.equal((await response).status(), 200);
      const detail = await page.request.get(new URL(`/v1/records/companies/${company}`, base).href, { headers });
      assert.equal(Number((await detail.json()).data.annualRevenue), 1400.25);
      console.log(`✓ contacts ${width}px：在联系人卡片组合编辑，写回关联公司而非联系人`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
