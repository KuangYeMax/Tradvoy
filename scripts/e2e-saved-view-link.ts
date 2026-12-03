// Real clipboard and session authorization on the isolated localhost app only.
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { base, launchSavedViewBrowser, login } from "./e2e-saved-view-browser.ts";

const browser = await launchSavedViewBrowser();
const copyButton = (page: Page) => page.getByRole("button", { name: "复制当前视图链接", exact: true });
const unavailable = "这个保存视图已不可用或无权使用，未加载其筛选。";
const denied = async (page: Page, link: string, detailPath: string) => {
  const recordRequests: string[] = [];
  const count = (r: { url(): string }) => {
    if (new URL(r.url()).pathname.startsWith("/v1/records/leads")) recordRequests.push(r.url());
  };
  page.on("request", count);
  try {
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === detailPath);
    await page.goto(link);
    assert.equal((await response).status(), 404);
    await page.getByText(unavailable, { exact: true }).waitFor();
    assert.deepEqual(recordRequests, []);
  } finally {
    page.off("request", count);
  }
};

try {
  for (const width of [1440, 390]) {
    const owner = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const colleague = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const outsider = await browser.newPage({ locale: "zh-CN" });
    const fallback = await browser.newPage({ locale: "zh-CN" });
    try {
      await owner.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.origin });
      await fallback.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: undefined });
      });
      const headers = await login(owner, "admin.a@tradvoy.local");
      await login(colleague, "manager.a@tradvoy.local");
      await login(outsider, "admin.b@tradvoy.local");
      await login(fallback, "admin.a@tradvoy.local");
      const name = "分享链接 " + width;
      const added = await owner.request.post(new URL("/v1/views", base).href, {
        headers,
        data: {
          object: "leads",
          name,
          visibility: "company",
          state: { mode: "list", filter: { source: ["website"] } },
        },
      });
      assert.equal(added.status(), 201, await added.text());
      const { id } = (await added.json()).data as { id: string };
      const path = "/v1/views/" + id;
      const view = new URL("/leads", base);
      view.searchParams.set("sv", id);
      const incoming = new URL(view);
      incoming.searchParams.set("f", "should-not-copy");
      incoming.searchParams.set("q", "do-not-copy");
      incoming.hash = "unrelated";
      await owner.goto(incoming.href);
      await owner.getByText("当前视图：" + name, { exact: true }).waitFor();
      await owner.keyboard.press("/");
      const keyword = owner.getByPlaceholder("按名称搜索…");
      await keyword.fill("未保存的本地文字");
      await keyword.press("Enter");
      await owner.getByRole("button", { name: "放弃临时修改", exact: true }).waitFor();
      await copyButton(owner).click();
      await owner.getByText("已复制视图链接，打开时仍按查看者权限。", { exact: true }).waitFor();
      const link = await owner.evaluate(() => navigator.clipboard.readText());
      assert.equal(link, view.href);
      assert.equal(owner.url(), incoming.href);

      const matches = colleague.waitForResponse((r) => {
        const u = new URL(r.url());
        return u.pathname === "/v1/records/leads" && u.searchParams.get("filter")?.includes("website") === true && !u.searchParams.has("q");
      });
      await colleague.goto(link);
      assert.equal((await matches).status(), 200);
      await colleague.getByText("当前视图：" + name, { exact: true }).waitFor();
      await denied(outsider, link, path);

      await fallback.goto(link);
      await copyButton(fallback).click();
      await fallback.getByText("未能复制到剪贴板，请手动复制链接。", { exact: true }).waitFor();
      assert.equal(await fallback.getByRole("textbox", { name: "视图链接", exact: true }).inputValue(), link);

      assert.equal((await owner.request.patch(new URL(path, base).href, { headers, data: { visibility: "private" } })).status(), 200);
      await denied(colleague, link, path);
      await owner.goto(view.href);
      await owner.getByText("当前视图：" + name, { exact: true }).waitFor();
      assert.equal(await copyButton(owner).count(), 0);
      console.log(`✓ ${width}px：真实复制只含编号；同公司可开，跨公司／撤回共享无记录请求，私有无入口，失败可手抄`);
    } finally {
      await owner.close();
      await colleague.close();
      await outsider.close();
      await fallback.close();
    }
  }
} finally {
  await browser.close();
}
