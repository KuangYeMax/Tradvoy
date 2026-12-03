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
            name: "电话夹具 " + width,
            phone: "0086 010 12345678",
            source: "website",
            ...(object === "contacts" ? { companyId, gender: "unknown" } : {}),
          },
        });
        assert.equal(r.status(), 201, await r.text());
        const { id } = (await r.json()).data as { id: string };
        const apiPath = `/v1/records/${object}/${id}`;
        await page.goto(new URL(`/${object}/${id}`, base).href);
        const trigger = page.getByRole("button", { name: "电话", exact: true });
        await trigger.waitFor();
        assert((await trigger.innerText()).includes("010-12345678"));
        await trigger.click();
        const input = page.getByRole("textbox", { name: "电话", exact: true });
        assert.equal(await input.getAttribute("type"), "tel");
        await input.fill("+1 (202) 555-0100 ext 234");
        const saved = page.waitForResponse((res) => res.request().method() === "PATCH" && new URL(res.url()).pathname === apiPath);
        await input.press("Enter");
        const result = await saved;
        assert.equal(result.status(), 200, await result.text());
        assert.equal((await result.json()).data.phone, "+12025550100-234");
        await page.reload();
        await trigger.waitFor();
        assert((await trigger.innerText()).includes("+12025550100-234"));
        const persisted = await page.request.get(new URL(apiPath, base).href, { headers });
        assert.equal((await persisted.json()).data.phone, "+12025550100-234");
        console.log(`✓ ${object} ${width}px：真实详情打开电话输入、保存并刷新，前后端号码统一`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
