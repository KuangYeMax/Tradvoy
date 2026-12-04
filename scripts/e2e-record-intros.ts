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
      const text = "第一行合成介绍\n第二行保持换行";
      const add = async (type: string, data: object) => {
        const response = await page.request.post(new URL("/v1/records/" + type, base).href, { headers, data });
        assert.equal(response.status(), 201, await response.text());
        return (await response.json()).data.id as string;
      };
      const companyId = await add("companies", { name: "介绍测试公司 " + width, source: "website", description: text });
      const dealId = await add("opportunities", { name: "描述测试商机 " + width, companyId, source: "website", description: text });
      for (const [type, id] of [
        ["companies", companyId],
        ["opportunities", dealId],
      ]) {
        const path = "/v1/records/" + type + "/" + id;
        await page.goto(new URL("/" + type + "/" + id, base).href);
        const headingArea = page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
        const trigger = headingArea.locator("[data-edit-trigger]").filter({ hasText: "第一行合成介绍" }).first();
        await trigger.waitFor();
        const label = await trigger.getAttribute("aria-label");
        assert(label);
        const edit = page.getByRole("textbox", { name: label, exact: true });
        await trigger.press("F2");
        assert.equal(await edit.inputValue(), text);
        const shortBox = await edit.boundingBox();
        assert(shortBox && shortBox.height < 96, "短介绍按原版行高显示，不占 192px");
        await edit.fill(Array.from({ length: 10 }, (_, i) => "这行不保存 " + i).join("\n"));
        await page.waitForFunction(
          ({ targetLabel, height }) =>
            Array.from(document.querySelectorAll("textarea")).some((el) => el.getAttribute("aria-label") === targetLabel && el.offsetHeight > height + 30),
          { targetLabel: label, height: shortBox.height },
        );
        await edit.press("Escape");
        await trigger.waitFor();
        const read = async () => (await (await page.request.get(new URL(path, base).href, { headers })).json()).data.description;
        assert.equal(await read(), text);
        if (width === 390) await headingArea.getByRole("button", { name: "修改" + label, exact: true }).tap();
        else await trigger.press("Enter");
        const target = "这次实际写入\n保留第二行";
        await edit.fill(target);
        const changed = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === path);
        await page
          .getByRole("heading", { level: 1 })
          .first()
          .click({ position: { x: 2, y: 2 } });
        assert.equal((await changed).status(), 200);
        assert.equal(await read(), target);
        console.log(`✓ ${type} ${width}px：显示、Escape不写、多行失焦保存与真实读回`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
