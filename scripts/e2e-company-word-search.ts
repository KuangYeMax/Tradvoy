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
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const res = await page.request.post(new URL("/v1/records/companies", base).href, {
        headers: { "x-tenant-id": tenant.id },
        data: {
          name: "峡桐测试 " + width,
          source: "website",
          website: "https://company-" + width + ".example",
          linkedin: "https://www.linkedin.com/company/rigworks",
        },
      });
      assert.equal(res.status(), 201, await res.text());
      const { id } = (await res.json()).data as { id: string };
      await page.goto(new URL("/companies", base).href);
      const row = page.locator(`a[href="/companies/${id}"]`);
      await row.waitFor();
      const filter = page.getByRole("button", { name: "筛选", exact: true });
      await filter.click();
      const input = page.getByRole("textbox", { name: "搜索公司名、网站或 LinkedIn" });
      const query = `峡桐，company-${width} rigworks`;
      await input.dispatchEvent("compositionstart");
      await input.fill(query);
      await page.waitForTimeout(360);
      assert.equal(new URL(page.url()).searchParams.get("q"), null);
      await input.dispatchEvent("compositionend");
      await page.waitForURL((url) => url.searchParams.get("q") === query);
      await row.waitFor();
      await input.fill("不存在的域名");
      await input.press("Enter");
      await page.waitForURL((url) => url.searchParams.get("q") === "不存在的域名");
      await row.waitFor({ state: "hidden" });
      await page.getByLabel("清空", { exact: true }).click();
      await page.waitForURL((url) => !url.searchParams.get("q"));
      await row.waitFor();
      console.log(`✓ 公司 ${width}px：中文组合输入、网站/LinkedIn 组合查询、回车和清空`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
