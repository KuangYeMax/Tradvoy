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
      const add = await page.request.post(new URL("/v1/records/leads", base).href, {
        headers,
        data: { name: "侧栏交互验证 " + width, jobTitle: "采购经理", source: "website" },
      });
      assert.equal(add.status(), 201);
      const { id } = (await add.json()).data as { id: string };
      await page.goto(new URL("/leads/" + id, base).href);
      const dt = page.locator("dt").getByText("职位", { exact: true });
      const row = page.locator("dl > div").filter({ has: dt }).first();
      const bare = row.getByRole("button", { name: "职位", exact: true });
      const pencil = row.getByRole("button", { name: "修改职位", exact: true });
      const input = row.getByRole("textbox", { name: "职位", exact: true });
      if (width === 390) await bare.tap();
      else await bare.click();
      assert.equal(await input.count(), 0, "单击只查看，不能打开编辑器");
      for (const key of ["F2", "Enter"] as const) {
        await bare.press(key);
        await input.waitFor();
        assert(await input.evaluate((el) => el.ownerDocument.activeElement === el));
        await input.press("Escape");
        await bare.waitFor();
      }
      if (width !== 390) {
        await bare.dblclick();
        await input.waitFor();
        await input.press("Escape");
        await bare.waitFor();
        await bare.hover();
        await pencil.click();
      } else {
        await pencil.tap();
      }
      await input.fill("海外采购主管");
      const patch = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/v1/records/leads/" + id);
      await input.press("Enter");
      assert.equal((await patch).status(), 200);
      await bare.getByText("海外采购主管", { exact: true }).waitFor();
      const detail = await page.request.get(new URL("/v1/records/leads/" + id, base).href, { headers });
      assert.equal((await detail.json()).data.jobTitle, "海外采购主管");
      console.log(`✓ ${width}px：单击保持查看，Enter/F2、铅笔、桌面双击正常；取消和真实保存通过`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
