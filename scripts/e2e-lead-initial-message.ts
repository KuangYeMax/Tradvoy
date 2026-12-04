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
      const msg = Array.from({ length: 8 }, (_, i) => `原始信息合成段落 ${i + 1}`).join("\n");
      const add = await page.request.post(new URL("/v1/records/leads", base).href, {
        headers,
        data: { name: "原始信息验证 " + width, message: msg, source: "website" },
      });
      assert.equal(add.status(), 201, await add.text());
      const { id } = (await add.json()).data as { id: string };
      const path = "/v1/records/leads/" + id;
      const read = async () => ((await (await page.request.get(new URL(path, base).href, { headers })).json()).data as Record<string, unknown>).message;
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.origin });
      await page.goto(new URL("/leads/" + id, base).href);
      const body = page.getByRole("button", { name: "原始信息", exact: true });
      const para = body.locator("p");
      await para.waitFor();
      assert(await para.evaluate((el) => el.scrollHeight > el.clientHeight));
      if (width === 390) await para.tap();
      else await para.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-edit-trigger][aria-label="原始信息"] p');
        return !!el && el.scrollHeight <= el.clientHeight + 1;
      });
      const editor = page.getByRole("textbox", { name: "原始信息", exact: true });
      assert.equal(await editor.count(), 0, "只展开不进入编辑");
      await body.press("F2");
      await editor.waitFor();
      await editor.fill("取消内容");
      await editor.press("Escape");
      await body.waitFor();
      assert.equal(await read(), msg);
      if (width === 390) await page.getByRole("button", { name: "修改原始信息", exact: true }).tap();
      else await body.press("Enter");
      await editor.waitFor();
      await editor.fill("本地真实保存第一句");
      await editor.press("End");
      await editor.press("Enter");
      await editor.pressSequentially("第二句");
      const wanted = "本地真实保存第一句\n第二句";
      assert.equal(await editor.inputValue(), wanted);
      assert.equal(await read(), msg);
      const done = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === path);
      await page
        .getByRole("heading", { level: 1 })
        .first()
        .click({ position: { x: 2, y: 2 } });
      assert.equal((await done).status(), 200);
      await body.waitFor();
      assert.equal(await read(), wanted);
      const copy = page.getByRole("button", { name: "复制原始信息", exact: true });
      if (width === 390) await copy.tap();
      else {
        await body.hover();
        await copy.click();
      }
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), wanted);
      const blankResponse = await page.request.post(new URL("/v1/records/leads", base).href, {
        headers,
        data: { name: "原始信息留空 " + width, source: "website" },
      });
      assert.equal(blankResponse.status(), 201);
      const blankId = (await blankResponse.json()).data.id as string;
      await page.goto(new URL("/leads/" + blankId, base).href);
      await body.getByText("填写原始信息").waitFor();
      assert.equal(await page.getByRole("button", { name: "复制原始信息", exact: true }).count(), 0);
      const role = await page.request.post(new URL("/v1/roles", base).href, {
        headers,
        data: {
          key: "initial-note-viewer-" + width,
          name: "原始信息查看员 " + width,
          permissions: { pages: ["*"], objects: { leads: { view: "all", create: false, edit: "none", delete: "none" } }, capabilities: [] },
        },
      });
      assert.equal(role.status(), 201);
      const viewer = "lead-note-viewer-" + width + "@test.example";
      const member = await page.request.post(new URL("/v1/members", base).href, {
        headers,
        data: { name: "原始信息查看员", email: viewer, password: DEMO_PASSWORD, roleId: (await role.json()).id },
      });
      assert.equal(member.status(), 201);
      const eye = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width < 500 });
      try {
        assert.equal((await eye.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: viewer, password: DEMO_PASSWORD } })).status(), 200);
        await eye.goto(new URL("/leads/" + id, base).href);
        await eye
          .getByText(/本地真实保存第一句/)
          .first()
          .waitFor();
        assert.equal(await eye.getByRole("button", { name: "修改原始信息", exact: true }).count(), 0);
        await eye.goto(new URL("/leads/" + blankId, base).href);
        await eye.getByRole("heading", { level: 1 }).first().waitFor();
        assert.equal(await eye.getByText("填写原始信息").count(), 0);
      } finally {
        await eye.close();
      }
      console.log(`✓ ${width}px：折叠/多行编辑/保存复制以及空白和查看角色规则通过`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
