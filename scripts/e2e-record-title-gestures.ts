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
      const heading = page.locator('div[role="heading"][aria-level="1"]').first();
      const text = heading.getByRole("button", { name: "名称", exact: true });
      const pencil = heading.getByRole("button", { name: "修改名称", exact: true });
      const input = heading.getByRole("textbox", { name: "名称", exact: true });
      if (width === 390) await text.tap();
      else await text.click();
      assert.equal(await input.count(), 0);
      if (width === 390) await pencil.tap();
      else await text.dblclick();
      await input.fill("仅为取消验证");
      await input.press("Escape");
      await text.getByText("侧栏交互验证 " + width, { exact: true }).waitFor();
      await text.press("F2");
      await input.fill("");
      await input.press("Enter");
      await heading.getByRole("alert").getByText("必填", { exact: true }).waitFor();
      await input.fill("标题保存 " + width);
      const path = "/v1/records/leads/" + id;
      if (width === 390) {
        await page.route(
          (u) => u.pathname === path,
          (route) => {
            if (route.request().method() !== "PATCH") return route.continue();
            return route.fulfill({ status: 503, json: { error: { code: "INTERNAL", message: "隔离测试：保存失败" } } });
          },
          { times: 1 },
        );
        await input.press("Enter");
        await heading.getByRole("alert").getByText("隔离测试：保存失败", { exact: true }).waitFor();
        assert.equal(await input.inputValue(), "标题保存 " + width);
      }
      const patch = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === path);
      await input.press("Enter");
      assert.equal((await patch).status(), 200);
      await text.getByText("标题保存 " + width, { exact: true }).waitFor();
      const detail = await page.request.get(new URL(path, base).href, { headers });
      assert.equal((await detail.json()).data.name, "标题保存 " + width);
      const role = await page.request.post(new URL("/v1/roles", base).href, {
        headers,
        data: {
          key: "title-viewer-" + width,
          name: "标题查看员 " + width,
          permissions: { pages: ["*"], objects: { leads: { view: "all", create: false, edit: "none", delete: "none" } }, capabilities: [] },
        },
      });
      assert.equal(role.status(), 201);
      const viewerEmail = "title-viewer-" + width + "@test.example";
      const member = await page.request.post(new URL("/v1/members", base).href, {
        headers,
        data: { name: "隔离验证查看员", email: viewerEmail, password: DEMO_PASSWORD, roleId: (await role.json()).id },
      });
      assert.equal(member.status(), 201);
      const view = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width < 500 });
      try {
        const signedIn = await view.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: viewerEmail, password: DEMO_PASSWORD } });
        assert.equal(signedIn.status(), 200);
        const isolated = await view.request.get(new URL(path, base).href, { headers });
        assert.equal((await isolated.json()).editable, false);
        await view.goto(new URL("/leads/" + id, base).href);
        const readOnlyTitle = view.locator('div[role="heading"][aria-level="1"]').first();
        await readOnlyTitle.getByText("标题保存 " + width, { exact: true }).waitFor();
        assert.equal(await readOnlyTitle.locator("[data-edit-trigger]").count(), 0);
        assert.equal(await view.getByRole("button", { name: "修改职位", exact: true }).count(), 0);
      } finally {
        await view.close();
      }
      console.log(`✓ ${width}px：标题点按只读，编辑后取消、必填、失败保留和提交回读；真查看角色不显示编辑入口`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
