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
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const options = await page.request.get(new URL("/v1/options?set=leadStatus", base).href, { headers });
      assert.equal(options.status(), 200);
      const item = ((await options.json()).data as { key: string; id: string }[]).find((o) => o.key === "working");
      assert(item);
      const name = "颜色回归 " + width;
      const lead = await page.request.post(new URL("/v1/records/leads", base).href, { headers, data: { name, source: "website" } });
      assert.equal(lead.status(), 201, await lead.text());
      const { id } = (await lead.json()).data as { id: string };
      const move = await page.request.patch(new URL("/v1/records/leads/" + id, base).href, { headers, data: { statusId: item.id } });
      assert.equal(move.status(), 200, await move.text());
      const path = new URL("/leads?q=" + encodeURIComponent(name), base).href;
      const badge = (tone: string) => page.getByRole("row").filter({ hasText: name }).locator(`[data-slot="badge"][data-variant="${tone}"]`);
      const check = async (tone: string) => {
        await page.goto(path);
        await badge(tone).first().waitFor();
      };
      const edit = async () => {
        await page.goto(new URL("/settings/options", base).href);
        await page.getByRole("navigation", { name: "选项组", exact: true }).getByRole("button", { name: "线索状态", exact: true }).click();
        const btn = page.getByRole("button", { name: "修改 跟进中 的颜色", exact: true });
        await btn.waitFor();
        assert.equal(await page.getByRole("button", { name: "修改 新线索 的颜色", exact: true }).count(), 0);
        await btn.click();
        return page.getByRole("dialog");
      };
      const color = async (value: string | null, label: string) => {
        const pane = await edit();
        const radio = pane.getByRole("radio", { name: label, exact: true });
        await radio.focus();
        await radio.press("Space");
        assert(await radio.isChecked());
        const pending = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.endsWith("/color"));
        await pane.getByRole("button", { name: "保存", exact: true }).click();
        const res = await pending;
        assert.equal(res.status(), 200, await res.text());
        assert.deepEqual(res.request().postDataJSON(), { color: value });
        await pane.waitFor({ state: "hidden" });
      };
      await check("info");
      let changes = 0;
      page.on("request", (r) => {
        if (r.method() === "PATCH" && new URL(r.url()).pathname.endsWith("/color")) changes++;
      });
      const uncommitted = await edit();
      const save = uncommitted.getByRole("button", { name: "保存", exact: true });
      assert(await save.isDisabled());
      await uncommitted.getByRole("radio", { name: "红色", exact: true }).check();
      await uncommitted.getByRole("button", { name: "取消", exact: true }).click();
      await uncommitted.waitFor({ state: "hidden" });
      await check("info");
      assert.equal(changes, 0);
      await color("purple", "紫色");
      await check("ai");
      await color(null, "默认颜色");
      await check("info");
      assert.equal(changes, 2);
      console.log(`✓ ${width}px：色盘键盘选择、取消不写、真实记录改色并恢复默认`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
