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
      assert.deepEqual([...active.searchParams.entries()], [["sv", safe]]);
      await viewer.getByText("当前视图：正常保存视图", { exact: true }).waitFor();
      await viewer.keyboard.press("/");
      const keyword = viewer.getByPlaceholder("按名称搜索…");
      await keyword.fill("临时筛选");
      const temporaryResult = viewer.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === "/v1/records/leads" && u.searchParams.get("q") === "临时筛选";
      });
      await keyword.press("Enter");
      assert.equal((await temporaryResult).status(), 200);
      await viewer.getByText("调整尚未保存，刷新会恢复保存的版本。可用「另存为视图」保留调整。").waitFor();
      assert.equal(viewer.url(), active.href);
      const requests: string[] = [];
      const watchWrites = (r: { method(): string; url(): string }) => {
        if (new URL(r.url()).pathname.startsWith("/v1/views") && r.method() !== "GET") requests.push(r.method());
      };
      viewer.on("request", watchWrites);
      const checked = viewer.waitForResponse((r) => new URL(r.url()).pathname === "/v1/views/" + safe);
      await viewer.getByRole("button", { name: "放弃临时修改", exact: true }).click();
      assert.equal((await checked).status(), 200);
      await viewer.getByText("当前视图：正常保存视图", { exact: true }).waitFor();
      assert.equal(await viewer.getByRole("button", { name: "放弃临时修改", exact: true }).count(), 0);
      assert.equal(viewer.url(), active.href);
      assert.deepEqual(requests, []);
      viewer.off("request", watchWrites);
      const fresh = viewer.waitForResponse((r) => new URL(r.url()).pathname === "/v1/views/" + safe);
      const filtered = viewer.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === "/v1/records/leads" && !u.searchParams.has("q") && u.searchParams.get("filter")?.includes("website") === true;
      });
      await viewer.reload();
      assert.equal((await fresh).status(), 200);
      assert.equal((await filtered).status(), 200);
      assert.equal(viewer.url(), active.href);

      await control.click();
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).waitFor();
      const changed = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "private" } });
      assert.equal(changed.status(), 200);
      await viewer.getByRole("button", { name: "正常保存视图", exact: true }).click();
      await viewer.getByText("视图已变更或不可用，已保留当前筛选。").waitFor();
      assert.equal(viewer.url(), active.href);
      const attempted: string[] = [];
      const watchRecords = (r: { url(): string }) => {
        if (new URL(r.url()).pathname.startsWith("/v1/records/leads")) attempted.push(r.url());
      };
      viewer.on("request", watchRecords);
      const notVisible = viewer.waitForResponse((r) => new URL(r.url()).pathname === "/v1/views/" + safe);
      await viewer.reload();
      assert.equal((await notVisible).status(), 404);
      await viewer.getByText("这个保存视图已不可用或无权使用，未加载其筛选。").waitFor();
      assert.deepEqual(attempted, []);
      viewer.off("request", watchRecords);
      await viewer.getByRole("button", { name: "返回普通列表", exact: true }).click();
      await viewer.waitForURL(new URL("/leads", base).href);
      const sharedAgain = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "company" } });
      assert.equal(sharedAgain.status(), 200);
      await viewer.goto(active.href);
      await viewer.getByText("当前视图：正常保存视图", { exact: true }).waitFor();
      await viewer.keyboard.press("/");
      await keyword.fill("再做临时修改");
      await keyword.press("Enter");
      const discard = viewer.getByRole("button", { name: "放弃临时修改", exact: true });
      await discard.waitFor();
      assert.equal((await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "private" } })).status(), 200);
      await discard.click();
      await viewer.getByText("这个保存视图已不可用或无权使用，未加载其筛选。").waitFor();
      console.log(`✓ ${width}px：放弃临时修改重新确认权限，不写入，撤回时不恢复旧配置`);
      const restored = await owner.request.patch(new URL("/v1/views/" + safe, base).href, { headers, data: { visibility: "company" } });
      assert.equal(restored.status(), 200);
      console.log(`✓ ${width}px：受限不应用，刷新恢复真实筛选；撤销共享后刷新无记录请求`);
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
      assert.equal(await colleague.getByRole("button", { name: "更换 " + originalName + " 的图标", exact: true }).count(), 0);
      const apiPath = new URL("/v1/views/" + shared.id, base).href;
      // Old names remain valid storage values, but never become an arbitrary UI icon.
      const legacy = await editor.request.patch(apiPath, { headers, data: { icon: "old-icon" } });
      assert.equal(legacy.status(), 200);
      const ownerView = editor.getByRole("button", { name: originalName, exact: true });
      await ownerView.locator("svg.lucide-bookmark").waitFor();
      const changeIcon = editor.getByRole("button", { name: "更换 " + originalName + " 的图标", exact: true });
      const chooseStar = async () => {
        await changeIcon.click();
        await dialog.getByRole("combobox", { name: "视图图标" }).click();
        await editor.getByRole("option", { name: "星标", exact: true }).click();
      };
      await chooseStar();
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await picker.click();
      await ownerView.locator("svg.lucide-bookmark").waitFor();
      await chooseStar();
      const iconPatch = editor.waitForResponse((r) => r.request().method() === "PATCH" && r.url() === apiPath);
      await dialog.getByRole("button", { name: "保存", exact: true }).click();
      const changed = await iconPatch;
      assert.equal(changed.status(), 200, await changed.text());
      assert.deepEqual(changed.request().postDataJSON(), { icon: "star" });
      const iconResult = (await changed.json()).data;
      assert.equal(iconResult.name, originalName);
      assert.equal(iconResult.visibility, "company");
      assert.deepEqual(iconResult.state.filter, { source: ["website"] });
      await dialog.waitFor({ state: "hidden" });
      await colleague.reload();
      await colleague.getByRole("button", { name: "已保存视图", exact: true }).click();
      await colleague.getByRole("button", { name: originalName, exact: true }).locator("svg.lucide-star").waitFor();
      assert.equal(await colleague.getByRole("button", { name: "更换 " + originalName + " 的图标", exact: true }).count(), 0);
      assert.equal(editor.url(), start.href);
      console.log(`✓ ${width}px：未知图标回退；取消无更改；真实保存仅改图标，刷新后同事可读不可改`);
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
      const readOrder = async () => {
        const res = await editor.request.get(new URL("/v1/views?object=leads", base).href, { headers });
        assert.equal(res.status(), 200);
        return ((await res.json()) as { data: { id: string; name: string; sort: number; mine: boolean }[] }).data;
      };
      const teammateName = "同事视图 " + width;
      const teammate = await colleague.request.post(new URL("/v1/views", base).href, {
        headers: viewerHeaders,
        data: { object: "leads", name: teammateName, state: { mode: "list" }, visibility: "company" },
      });
      assert.equal(teammate.status(), 201, await teammate.text());
      const last = await create("新建视图", "排序测试 " + width, false);
      const original = await readOrder();
      await picker.click();
      await editor.getByText(teammateName, { exact: true }).waitFor();
      assert.equal(await editor.getByRole("button", { name: "上移 " + teammateName, exact: true }).count(), 0);
      assert(await editor.getByRole("button", { name: "下移 排序测试 " + width, exact: true }).isDisabled());
      const reorderPath = "**/v1/views/reorder";
      await editor.route(reorderPath, (route) => route.fulfill({ status: 503, json: { error: { code: "TEST", message: "test unavailable" } } }));
      const up = editor.getByRole("button", { name: "上移 排序测试 " + width, exact: true });
      await up.click();
      await editor.getByText("未能保存顺序，请刷新列表后再试。").waitFor();
      assert.deepEqual(await readOrder(), original);
      await editor.unroute(reorderPath);
      const saveOrder = editor.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/v1/views/reorder");
      if (width === 1440) {
        await editor.locator('[data-view-drag="' + last.id + '"]').dragTo(editor.locator('[data-view-drag="' + blank.id + '"]'));
      } else {
        await up.focus();
        await up.press("Enter");
      }
      const moved = await saveOrder;
      assert.equal(moved.status(), 200, await moved.text());
      const sent = moved.request().postDataJSON() as { object: string; ids: string[] };
      assert.equal(sent.object, "leads");
      assert.deepEqual(new Set(sent.ids), new Set(original.filter((x) => x.mine).map((x) => x.id)));
      await editor.getByText("视图顺序已保存。").waitFor();
      const saved = await readOrder();
      assert(saved.findIndex((x) => x.id === last.id) < saved.findIndex((x) => x.id === blank.id));
      assert.deepEqual(
        saved.find((x) => x.name === teammateName),
        original.find((x) => x.name === teammateName),
      );
      assert.equal(editor.url(), start.href);
      await editor.reload();
      await picker.click();
      await editor.getByRole("button", { name: "排序测试 " + width, exact: true }).waitFor();
      await editor.getByRole("button", { name: "默认私有 " + width, exact: true }).waitFor();
      const buttons = await editor.getByRole("button").allTextContents();
      assert(buttons.indexOf("排序测试 " + width) < buttons.indexOf("默认私有 " + width));
      console.log(`✓ ${width}px：仅本人同页视图参与重排；失败不改序，成功刷新保持，不改筛选`);
      assert.equal(editor.url(), start.href);
      console.log(`✓ ${width}px：仅创建者看到管理入口，改名保留共享，取消不删，确认后同事不可见`);
      console.log(`✓ ${width}px：新建默认私有，明确另存共享才对同事可见；当前筛选未改`);
    } finally {
      await editor.close();
      await colleague.close();
    }
  }
  for (const width of [1440, 390]) {
    const editor = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const second = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const viewer = await browser.newPage({ locale: "zh-CN" });
    try {
      const editorHeaders = await login(editor, "admin.a@tradvoy.local");
      await login(second, "admin.a@tradvoy.local");
      await login(viewer, "manager.a@tradvoy.local");
      const originalName = "原视图保存 " + width;
      const posted = await editor.request.post(new URL("/v1/views", base).href, {
        headers: editorHeaders,
        data: {
          object: "leads",
          name: originalName,
          visibility: "company",
          icon: "star",
          state: { mode: "list", filter: { source: ["website"] } },
        },
      });
      assert.equal(posted.status(), 201);
      const { id } = (await posted.json()).data as { id: string };
      const url = new URL("/leads", base);
      url.searchParams.set("sv", id);
      const detail = new URL("/v1/views/" + id + "?object=leads", base).href;
      const put = new URL("/v1/views/" + id + "/state?object=leads", base).href;
      const active = (page: Page) => page.getByText("当前视图：" + originalName, { exact: true });
      const edit = async (page: Page, word: string) => {
        await active(page).waitFor();
        await page.keyboard.press("/");
        const keyword = page.getByPlaceholder("按名称搜索…");
        await keyword.fill(word);
        await keyword.press("Enter");
        await page.getByRole("button", { name: "放弃临时修改", exact: true }).waitFor();
      };
      const save = (page: Page) => page.getByRole("button", { name: "保存到原视图", exact: true });
      const saveResponse = (page: Page) => page.waitForResponse((r) => r.request().method() === "PUT" && r.url() === put);
      await viewer.goto(url.href);
      await edit(viewer, "同事的临时修改");
      assert.equal(await save(viewer).count(), 0);
      await Promise.all([editor.goto(url.href), second.goto(url.href)]);
      const firstWord = "第一个页面的配置";
      const secondWord = "第二个页面的配置";
      await Promise.all([edit(editor, firstWord), edit(second, secondWord)]);
      const saving = saveResponse(editor);
      await save(editor).click();
      const succeeded = await saving;
      assert.equal(succeeded.status(), 200, await succeeded.text());
      const sent = succeeded.request().postDataJSON();
      assert.deepEqual(Object.keys(sent).sort(), ["expectedStateVersion", "state"]);
      assert.equal(sent.state.q, firstWord);
      const stored = await succeeded.json();
      assert.equal(stored.data.name, originalName);
      assert.equal(stored.data.visibility, "company");
      assert.equal(stored.data.icon, "star");
      await save(editor).waitFor({ state: "hidden" });
      assert.equal(editor.url(), url.href);

      const losing = saveResponse(second);
      await save(second).click();
      const conflict = await losing;
      assert.equal(conflict.status(), 409);
      assert.equal((await conflict.json()).error.code, "SAVED_VIEW_STATE_CONFLICT");
      assert.equal(conflict.request().postDataJSON().expectedStateVersion, sent.expectedStateVersion);
      await second.getByRole("alert").filter({ hasText: "视图配置已在别处更新" }).waitFor();
      assert(await save(second).isDisabled());
      const reloadStored = await (await editor.request.get(detail, { headers: editorHeaders })).json();
      assert.equal(reloadStored.data.state.q, firstWord);
      assert.equal(second.url(), url.href);
      await second.getByRole("button", { name: "另存为视图", exact: true }).click();
      const copyDialog = second.getByRole("dialog");
      await copyDialog.getByRole("textbox", { name: "视图名称" }).fill("保留冲突的改动 " + width);
      const copying = second.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/v1/views");
      await copyDialog.getByRole("button", { name: "保存", exact: true }).click();
      const copied = await copying;
      assert.equal(copied.status(), 201, await copied.text());
      const copy = (await copied.json()).data;
      assert.equal(copy.visibility, "private");
      assert.equal(copy.state.q, secondWord);
      const afterCopy = await (await editor.request.get(detail, { headers: editorHeaders })).json();
      assert.equal(afterCopy.data.state.q, firstWord);
      // Keep a real server reply in flight while a later local edit is made.
      const sentWord = "已发出保存的配置";
      const laterWord = "保存途中新增的修改";
      await edit(editor, sentWord);
      let received!: () => void;
      let release!: () => void;
      const responseHeld = new Promise<void>((resolve) => {
        received = resolve;
      });
      const releaseResponse = new Promise<void>((resolve) => {
        release = resolve;
      });
      await editor.route(
        put,
        async (route) => {
          const response = await route.fetch();
          received();
          await releaseResponse;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      const sending = saveResponse(editor);
      await save(editor).click();
      try {
        await responseHeld;
        await edit(editor, laterWord);
      } finally {
        release();
      }
      assert.equal((await sending).status(), 200);
      await editor.getByText("已保存到原视图", { exact: true }).last().waitFor();
      const sentOnly = await (await editor.request.get(detail, { headers: editorHeaders })).json();
      assert.equal(sentOnly.data.state.q, sentWord);
      assert(!(await save(editor).isDisabled()));
      const later = saveResponse(editor);
      await save(editor).click();
      const laterResponse = await later;
      assert.equal(laterResponse.status(), 200);
      assert.equal((await laterResponse.json()).data.state.q, laterWord);

      console.log(`✓ ${width}px：非作者无覆盖按钮；同作者双标签实际 200/409，冲突草稿可另存且不盖掉新版本`);
    } finally {
      await editor.close();
      await second.close();
      await viewer.close();
    }
  }
} finally {
  await browser.close();
}
