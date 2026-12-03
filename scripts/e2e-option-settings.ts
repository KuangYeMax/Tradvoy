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
    const owner = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    const sales = await browser.newPage({ locale: "zh-CN" });
    try {
      for (const [page, user] of [
        [owner, "admin.a"],
        [sales, "manager.a"],
      ] as const) {
        const r = await page.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: user + "@tradvoy.local", password: DEMO_PASSWORD } });
        assert.equal(r.status(), 200);
      }
      await sales.goto(new URL("/settings/options", base).href);
      await sales.waitForURL(new URL("/", base).href);
      await owner.goto(new URL("/settings/options", base).href);
      await owner.getByRole("heading", { name: "选项配置", exact: true }).waitFor();
      const navigation = owner.getByRole("navigation", { name: "选项组", exact: true });
      assert.equal(await navigation.getByRole("button").count(), 8);
      const response = owner.waitForResponse((res) => {
        const u = new URL(res.url());
        return u.pathname === "/v1/options/manage" && u.searchParams.get("set") === "leadStatus";
      });
      await navigation.getByRole("button", { name: "线索状态", exact: true }).click();
      assert.equal((await response).status(), 200);
      await owner
        .getByRole("button", { name: /修改.*的显示名/ })
        .first()
        .click();
      const dialog = owner.getByRole("dialog");
      const field = dialog.getByRole("textbox", { name: "显示名", exact: true });
      const name = "线索测试名称 " + width;
      await field.fill(name);
      await dialog.getByRole("combobox", { name: "语言", exact: true }).click();
      await owner.getByRole("option", { name: "English", exact: true }).click();
      await field.fill("History name " + width);
      const write = owner.waitForResponse((res) => res.request().method() === "PATCH" && new URL(res.url()).pathname.endsWith("/labels"));
      await dialog.getByRole("button", { name: "保存", exact: true }).click();
      const saved = await write;
      assert.equal(saved.status(), 200, await saved.text());
      assert.deepEqual(saved.request().postDataJSON(), { label: name, labels: { "en-US": "History name " + width } });
      await dialog.waitFor({ state: "hidden" });
      await owner.getByRole("button", { name: "修改 " + name + " 的显示名", exact: true }).waitFor();
      console.log(`✓ ${width}px：八组选择、管理员改多语言真实保存及刷新，经理被拦截`);
    } finally {
      await owner.close();
      await sales.close();
    }
  }
} finally {
  await browser.close();
}
