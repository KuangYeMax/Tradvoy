import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE!);
assert.equal(base.hostname, "127.0.0.1");
const browser = await chromium.launch({ executablePath: process.env.TV_CHROME, args: ["--no-sandbox"] });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD } });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const name = "海杉工程公司 " + width;
      const company = await page.request.post(new URL("/v1/records/companies", base).href, { headers, data: { name, source: "website" } });
      assert.equal(company.status(), 201, await company.text());
      const { id: companyId } = (await company.json()).data as { id: string };
      for (const object of ["contacts", "opportunities"] as const) {
        const res = await page.request.post(new URL(`/v1/records/${object}`, base).href, {
          headers,
          data: {
            name: "关联名本身不含公司",
            companyId,
            source: "website",
            ...(object === "contacts" ? { gender: "unknown" } : { amount: 105, currency: "USD" }),
          },
        });
        assert.equal(res.status(), 201, await res.text());
        const { id } = (await res.json()).data as { id: string };
        await page.goto(new URL(`/${object}${object === "opportunities" ? "?view=list" : ""}`, base).href);
        await page.getByRole("button", { name: "筛选", exact: true }).click();
        const search = page.getByPlaceholder(object === "contacts" ? "搜索姓名、公司名、邮箱或电话" : "搜索商机名或公司名", { exact: true });
        await search.fill(name);
        const row = page.locator(`a[href="/${object}/${id}"]`);
        await page.waitForURL((url) => url.searchParams.get("q") === name);
        await row.waitFor();
        await search.fill("根本没有的公司");
        await page.waitForURL((url) => url.searchParams.get("q") === "根本没有的公司");
        await row.waitFor({ state: "hidden" });
        console.log(`✓ ${object} ${width}px：通过关联公司名找到记录，换不匹配词后隐藏`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
