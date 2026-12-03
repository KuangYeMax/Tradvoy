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
            name: "列表搜索夹具 " + width,
            email: `test-${width}@parity.example`,
            phone: `0086 010 1234 ${width === 1440 ? "1440" : "0390"}`,
            source: "website",
            ...(object === "contacts"
              ? { companyId, gender: "unknown", linkedin: `https://linkedin.example/team/BoreFriend${width}` }
              : { company: "野杉勘探", website: `https://geodemo${width}.example` }),
          },
        });
        assert.equal(r.status(), 201, await r.text());
        const { id } = (await r.json()).data as { id: string };
        await page.goto(new URL(`/${object}`, base).href);
        const row = page.locator(`a[href="/${object}/${id}"]`);
        await row.waitFor();
        const search = async (q: string) => {
          await page.getByRole("button", { name: "筛选", exact: true }).click();
          const input = page.getByPlaceholder(object === "contacts" ? "搜索姓名、公司名、邮箱或电话" : "搜索线索、公司、邮箱或电话", { exact: true });
          await input.fill(q);
          const request = page.waitForResponse((res) => {
            const url = new URL(res.url());
            return res.request().method() === "GET" && url.pathname === `/v1/records/${object}` && url.searchParams.get("q") === q;
          });
          await input.press("Enter");
          const response = await request;
          assert.equal(response.status(), 200, await response.text());
        };
        await search(`TEST-${width}@PARITY.EXAMPLE`);
        await row.waitFor();
        await search("no-match@parity.example");
        await row.waitFor({ state: "hidden" });
        await search(`+86 (10) 1234-${width === 1440 ? "1440" : "0390"}`);
        await row.waitFor();
        if (object === "leads") {
          // 原版搜索的词可分别命中不同字段，词序不限制。
          await search("野杉");
          await row.waitFor();
          await search("野杉 89");
          await row.waitFor({ state: "hidden" });
          await search(`geodemo${width}，野杉`);
          await row.waitFor();
          await search(`geodemo${width} 不相关`);
          await row.waitFor({ state: "hidden" });
          await search(`野杉 geodemo${width}`);
          await row.waitFor();
        }
        if (object === "contacts") {
          await search("原版");
          await row.waitFor();
          await search("错词");
          await row.waitFor({ state: "hidden" });
          await search(`BoreFriend${width}，原版`);
          await row.waitFor();
          await search(`BoreFriend${width} 错误公司`);
          await row.waitFor({ state: "hidden" });
          await search(`原版 BoreFriend${width}`);
          await row.waitFor();
        }
        console.log(`✓ ${object} ${width}px：列表实际按邮件和格式化电话找到客户，无匹配时不显示`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
