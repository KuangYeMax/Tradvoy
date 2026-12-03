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
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const company = await page.request.post(new URL("/v1/records/companies", base).href, { headers, data: { name: "电话原版对照", source: "website" } });
      assert.equal(company.status(), 201);
      const { id: companyId } = (await company.json()).data as { id: string };
      for (const object of ["leads", "contacts"] as const) {
        const r = await page.request.post(new URL(`/v1/records/${object}`, base).href, {
          headers,
          data: {
            name: "拼音确认夹具 " + width,
            email: `test-${width}@parity.example`,
            phone: `0086 010 1234 ${width === 1440 ? "1440" : "0390"}`,
            source: "website",
            ...(object === "contacts" ? { companyId, gender: "unknown" } : {}),
          },
        });
        assert.equal(r.status(), 201, await r.text());
        const row = page.getByText("拼音确认夹具 " + width, { exact: true });
        const searchUrl = (q: string) =>
          page.waitForResponse((res) => {
            const url = new URL(res.url());
            return res.request().method() === "GET" && url.pathname === `/v1/records/${object}` && url.searchParams.get("q") === q;
          });
        await page.goto(new URL(`/${object}?scope=team&page=2`, base).href);
        await page.getByRole("button", { name: "筛选", exact: true }).waitFor();
        await page.keyboard.press("/");
        const input = page.getByPlaceholder(object === "contacts" ? "在联系人中筛选…" : "搜索线索、公司、邮箱或电话", { exact: true });
        await input.waitFor();
        await page.waitForFunction(
          (label) => document.activeElement?.getAttribute("placeholder") === label,
          object === "contacts" ? "在联系人中筛选…" : "搜索线索、公司、邮箱或电话",
        );
        const first = searchUrl(`TEST-${width}@PARITY.EXAMPLE`);
        await input.fill(`TEST-${width}@PARITY.EXAMPLE`);
        assert.equal((await first).status(), 200);
        await row.waitFor();
        assert.equal(new URL(page.url()).searchParams.get("page"), null);
        assert.equal(await input.isVisible(), true);
        await input.dispatchEvent("compositionstart");
        await input.fill("pinyinqueren");
        await input.press("Enter");
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 420)));
        assert.equal(new URL(page.url()).searchParams.get("q"), `TEST-${width}@PARITY.EXAMPLE`);
        assert.equal(await input.isVisible(), true);
        await input.fill("拼音确认夹具");
        const chinese = searchUrl("拼音确认夹具");
        await input.dispatchEvent("compositionend", { data: "拼音确认夹具" });
        assert.equal((await chinese).status(), 200);
        await row.waitFor();
        const finish = searchUrl("no-match@parity.example");
        await input.fill("no-match@parity.example");
        await input.press("Enter");
        assert.equal((await finish).status(), 200);
        await row.waitFor({ state: "hidden" });
        await input.waitFor({ state: "hidden" });
        await page.keyboard.press("/");
        await input.waitFor();
        await input.fill("new-pending@parity.example");
        if (object === "contacts") await page.getByRole("menuitem", { name: "清除筛选", exact: true }).click();
        else await page.getByRole("group", { name: "筛选", exact: true }).getByRole("button", { name: "清空", exact: true }).click();
        await page.waitForURL((url) => !url.searchParams.has("q"));
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 420)));
        assert.equal(new URL(page.url()).searchParams.has("q"), false);
        await row.waitFor();
        console.log(`✓ ${object} ${width}px：斜杠聚焦、自动搜索、拼音确认、立即提交和取消待搜索均通过`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
