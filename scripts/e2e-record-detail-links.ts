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
      const website = "https://www.source-link.example/catalog?campaign=example";
      const linkedin = "https://www.linkedin.com/company/acme%20tools/?trk=synthetic";
      const add = await page.request.post(new URL("/v1/records/companies", base).href, {
        headers,
        data: { name: "详情链接验证 " + width, website, linkedin, source: "website" },
      });
      assert.equal(add.status(), 201, await add.text());
      const { id } = (await add.json()).data as { id: string };
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.origin });
      await page.goto(new URL("/companies/" + id, base).href);
      for (const [shown, raw] of [
        ["source-link.example", website],
        ["linkedin.com/company/acme tools", linkedin],
      ]) {
        const link = page.getByRole("link").filter({ hasText: shown }).first();
        await link.waitFor();
        assert.equal((await link.innerText()).trim(), shown);
        assert.equal(await link.getAttribute("href"), raw);
        assert.equal(await link.getAttribute("title"), raw);
        assert.equal(await link.getAttribute("target"), "_blank");
        assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
        const area = link.locator("xpath=ancestor::dd[1]");
        const copy = area.getByRole("button", { name: /复制.*完整链接/ });
        if (width === 390) await copy.tap();
        else {
          await link.hover();
          await copy.click();
        }
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), raw);
        assert.equal(await page.context().pages().length, 1, "复制没有导航");
      }
      const field = page.locator("[data-edit-trigger]").filter({ hasText: "source-link.example" }).first();
      const label = await field.getAttribute("aria-label");
      assert(label);
      await field.press("F2");
      const editor = page.getByRole("textbox", { name: label, exact: true });
      await editor.waitFor();
      assert.equal(await editor.inputValue(), website);
      await editor.press("Escape");
      await field.waitFor();
      const next = "https://www.updated-link.example/path";
      await field.press("Enter");
      await editor.fill(next);
      const endpoint = "/v1/records/companies/" + id;
      const patch = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === endpoint);
      await editor.press("Enter");
      assert.equal((await patch).status(), 200);
      const saved = await page.request.get(new URL(endpoint, base).href, { headers });
      assert.equal((await saved.json()).data.website, next);
      const changed = page.getByRole("link").filter({ hasText: "updated-link.example" }).first();
      await changed.waitFor();
      console.log(`✓ ${width}px：域名/LinkedIn 路径、完整 URL 复制、取消及真实保存`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
