import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1");
assert(process.env.TV_CHROME);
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
      const fixturePhone = width === 390 ? "2025550151" : "2025550182";
      const add = async (data: object) => {
        const response = await page.request.post(new URL("/v1/records/leads", base).href, { headers, data: { source: "website", ...data } });
        assert.equal(response.status(), 201, await response.text());
        return (await response.json()).data.id as string;
      };
      const fields = { name: "对照甲 " + width, email: "desk" + width + "@example.com" };
      const source = await add({
        ...fields,
        company: "Match" + width + " Co., Ltd.",
        phone: "+1 " + fixturePhone,
        linkedin: "https://cn.linkedin.com/in/verify-" + width + "/details/",
      });
      const duplicate = await add({
        ...fields,
        company: "Match" + width,
        phone: fixturePhone,
        linkedin: "https://linkedin.com/in/verify-" + width + "?test=1",
      });
      const independent = await add({ name: "无其他候选 " + width });
      await page.goto(new URL("/leads/" + source, base).href);
      const notice = page.getByRole("region", { name: "可能重复的线索" });
      const link = notice.getByRole("link", { name: "对照甲 " + width + " / Match" + width });
      await link.waitFor();
      assert.match(await notice.innerText(), /邮箱、电话、LinkedIn 主页、人和公司相同/);
      assert.equal(await link.getAttribute("href"), "/leads/" + duplicate);
      if (width === 390) await link.tap();
      else await link.click();
      await page.waitForURL("**/leads/" + duplicate);
      const checking = page.waitForResponse((r) => r.url().endsWith("/v1/records/leads/" + independent + "?includeDuplicates=true"));
      await page.goto(new URL("/leads/" + independent, base).href);
      assert.equal((await checking).status(), 200);
      assert.equal(await notice.count(), 0);
      console.log("✓ 线索查重 " + width + "px：显示理由、可点进，没候选时不显示");
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
