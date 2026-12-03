// 仅测试已经初始化的隔离本地演示库；真实 Chromium 和 API，不模拟权限响应。
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert(["localhost", "127.0.0.1"].includes(base.hostname), "只允许隔离本地环境");
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请指定 Chromium");
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
async function login(page: Page, identifier: string) {
  await page.goto(new URL("/login", base).href);
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login");
  const me = (await (await page.request.get(new URL("/v1/auth/me", base).href)).json()) as { tenant: { id: string } };
  return { "x-tenant-id": me.tenant.id };
}
try {
  const owner = await browser.newPage({ locale: "zh-CN" });
  const headers = await login(owner, "admin.a@tradvoy.local");
  const write = async (name: string, state: Record<string, unknown>) => {
    const r = await owner.request.post(new URL("/v1/views", base).href, { headers, data: { object: "leads", name, state, visibility: "company" } });
    assert.equal(r.status(), 201, await r.text());
    return ((await r.json()) as { data: { id: string } }).data.id;
  };
  await write("需要授权的视图", { mode: "list", q: "仅创建人保留的关键词", filter: { source: ["website"] } });
  const safe = await write("正常保存视图", { mode: "list", filter: { source: ["website"] }, cols: ["name"] });
  for (const width of [1440, 390]) {
    const viewer = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    await login(viewer, "manager.a@tradvoy.local");
    try {
      const start = new URL("/leads?q=baseline-filter", base);
      await viewer.goto(start.href);
      const control = viewer.getByRole("button", { name: "已保存视图" });
      await control.click();
      await viewer.getByRole("button", { name: /需要授权的视图 · 受限/ }).click();
      await viewer.getByText("此视图包含你无权使用的配置，已保留当前筛选。").waitFor();
      assert.equal(viewer.url(), start.href);

      const applied = viewer.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === "/v1/records/leads" && u.searchParams.get("filter")?.includes("website") === true;
      });
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).click();
      assert.equal((await applied).status(), 200);
      const active = new URL(viewer.url());
      assert.equal(active.searchParams.has("q"), false);
      assert.equal(active.searchParams.get("cols"), "name");
      assert.deepEqual(JSON.parse(active.searchParams.get("f")!), { source: ["website"] });

      await control.click();
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).waitFor();
      const changed = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "private" } });
      assert.equal(changed.status(), 200);
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).click();
      await viewer.getByText("视图已变更或不可用，已保留当前筛选。").waitFor();
      assert.equal(viewer.url(), active.href);
      const restored = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "company" } });
      assert.equal(restored.status(), 200);
      console.log(`✓ ${width}px：受限不应用，正常视图应用完整过滤，陈旧共享重新校验`);
    } finally {
      await viewer.close();
    }
  }
  for (const width of [1440, 390]) {
    const editor = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const colleague = await browser.newPage({ locale: "zh-CN" });
    try {
      await login(editor, "admin.a@tradvoy.local");
      const viewerHeaders = await login(colleague, "manager.a@tradvoy.local");
      const start = new URL("/leads", base);
      start.searchParams.set("f", JSON.stringify({ source: ["website"] }));
      await editor.goto(start.href);
      const dialog = editor.getByRole("dialog");
      const create = async (label: string, name: string, share: boolean) => {
        await editor.getByRole("button", { name: label, exact: true }).click();
        const save = dialog.getByRole("button", { name: "保存", exact: true });
        assert(await save.isDisabled());
        await dialog.getByRole("textbox", { name: "视图名称" }).fill(name);
        const visibility = dialog.getByRole("combobox", { name: "可见范围" });
        assert.match(await visibility.innerText(), /仅自己/);
        if (share) {
          await visibility.click();
          await editor.getByRole("option", { name: "公司全员", exact: true }).click();
          await dialog.getByText("公司同事可看到这个视图，但仍按各自权限使用。").waitFor();
        }
        const response = editor.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/v1/views");
        await save.click();
        const r = await response;
        assert.equal(r.status(), 201, await r.text());
        await dialog.waitFor({ state: "hidden" });
        assert.equal(editor.url(), start.href);
        return ((await r.json()) as { data: { id: string; visibility: string; state: Record<string, unknown> } }).data;
      };
      const blank = await create("新建视图", "默认私有 " + width, false);
      assert.equal(blank.visibility, "private");
      assert.equal(blank.state.filter, undefined);
      const shared = await create("另存为视图", "明确共享 " + width, true);
      assert.equal(shared.visibility, "company");
      assert.deepEqual(shared.state.filter, { source: ["website"] });
      const seen = await colleague.request.get(new URL("/v1/views?object=leads", base).href, { headers: viewerHeaders });
      assert.equal(seen.status(), 200);
      const views = ((await seen.json()) as { data: { id: string; state: Record<string, unknown> }[] }).data;
      assert(!views.some((view) => view.id === blank.id));
      assert.deepEqual(views.find((view) => view.id === shared.id)?.state.filter, { source: ["website"] });
      const originalName = "明确共享 " + width;
      const renamed = "改名后仍共享 " + width;
      const picker = editor.getByRole("button", { name: "已保存视图", exact: true });
      await colleague.goto(new URL("/leads", base).href);
      await colleague.getByRole("button", { name: "已保存视图", exact: true }).click();
      await colleague.getByRole("button", { name: originalName, exact: true }).waitFor();
      assert.equal(await colleague.getByRole("button", { name: "改名 " + originalName, exact: true }).count(), 0);
      assert.equal(await colleague.getByRole("button", { name: "删除 " + originalName, exact: true }).count(), 0);

      await picker.click();
      await editor.getByRole("button", { name: "改名 " + originalName, exact: true }).click();
      await dialog.getByRole("textbox", { name: "视图名称" }).fill(renamed);
      const patch = editor.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/v1/views/" + shared.id);
      await dialog.getByRole("button", { name: "保存", exact: true }).click();
      const patched = await patch;
      assert.equal(patched.status(), 200, await patched.text());
      assert.deepEqual(patched.request().postDataJSON(), { name: renamed });
      assert.equal((await patched.json()).data.visibility, "company");
      await dialog.waitFor({ state: "hidden" });
      const visible = async () => {
        const list = await colleague.request.get(new URL("/v1/views?object=leads", base).href, { headers: viewerHeaders });
        assert.equal(list.status(), 200);
        return ((await list.json()) as { data: { id: string; name: string }[] }).data.find((x) => x.id === shared.id);
      };
      assert.equal((await visible())?.name, renamed);

      await picker.click();
      await editor.getByRole("button", { name: "删除 " + renamed, exact: true }).click();
      await dialog.getByText("确定删除「" + renamed + "」？不会删除任何客户记录。").waitFor();
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      assert.equal((await visible())?.name, renamed);
      await picker.click();
      await editor.getByRole("button", { name: "删除 " + renamed, exact: true }).click();
      const deletion = editor.waitForResponse((r) => r.request().method() === "DELETE" && new URL(r.url()).pathname === "/v1/views/" + shared.id);
      await dialog.getByRole("button", { name: "确认删除", exact: true }).click();
      assert.equal((await deletion).status(), 200);
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await visible(), undefined);
      assert.equal(editor.url(), start.href);
      console.log(`✓ ${width}px：仅创建者看到管理入口，改名保留共享，取消不删，确认后同事不可见`);
      console.log(`✓ ${width}px：新建默认私有，明确另存共享才对同事可见；当前筛选未改`);
    } finally {
      await editor.close();
      await colleague.close();
    }
  }
} finally {
  await browser.close();
}
