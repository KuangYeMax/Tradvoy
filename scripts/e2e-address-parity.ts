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
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width < 500 });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      for (const object of ["leads", "companies"] as const) {
        const created = await page.request.post(new URL(`/v1/records/${object}`, base).href, {
          headers,
          data: { name: "原版地址用例 " + width, source: "website", country: "CN", state: "CN-33", city: "杭州", address: "测试路 1 号" },
        });
        assert.equal(created.status(), 201, await created.text());
        const { id } = (await created.json()).data as { id: string };
        const apiPath = `/v1/records/${object}/${id}`;
        let writes = 0;
        const count = (r: { url(): string; method(): string }) => {
          if (r.method() === "PATCH" && new URL(r.url()).pathname === apiPath) writes++;
        };
        page.on("request", count);
        await page.goto(new URL(`/${object}/${id}`, base).href);
        const trigger = page.getByRole("button", { name: "地址", exact: true });
        const editor = page.getByRole("dialog", { name: "编辑地址", exact: true });
        const province = editor.getByRole("combobox", { name: "省 / 州", exact: true });
        const selectUSA = async () => {
          await editor.getByRole("combobox", { name: "国家 / 地区", exact: true }).click();
          await page.getByRole("option", { name: "美国", exact: true }).click();
          assert.equal((await province.innerText()).trim(), "—");
          assert.equal(await editor.getByRole("textbox", { name: "城市", exact: true }).inputValue(), "杭州");
          assert.equal(await editor.getByRole("textbox", { name: "地址", exact: true }).inputValue(), "测试路 1 号");
          assert.equal(writes, 0);
        };

        await trigger.getByText(/浙江省/).waitFor();
        if (width === 390) await trigger.tap();
        else await trigger.click();
        const search = editor.getByRole("textbox", { name: "搜索国家或省州", exact: true });
        await search.waitFor();
        await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "搜索国家或省州");
        await selectUSA();
        await editor.getByRole("textbox", { name: "城市", exact: true }).press("Escape");
        await editor.waitFor({ state: "hidden" });
        const before = await page.request.get(new URL(apiPath, base).href, { headers });
        assert.equal((await before.json()).data.state, "CN-33");
        assert.equal(writes, 0);

        const pencil = page.getByRole("button", { name: "修改地址", exact: true });
        if (width === 390) await pencil.tap();
        else {
          await trigger.hover();
          await pencil.click();
        }
        await search.waitFor();
        await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "搜索国家或省州");
        await search.fill("浙江");
        const zhejiang = editor.getByRole("button", { name: /浙江省/ });
        await zhejiang.waitFor();
        await search.fill("California");
        await zhejiang.waitFor({ state: "hidden" });
        const california = editor.getByRole("button", { name: "美国 California", exact: true });
        await california.click();
        assert.equal(await search.inputValue(), "");
        assert.equal((await editor.getByRole("combobox", { name: "国家 / 地区", exact: true }).innerText()).trim(), "美国");
        assert.equal(await editor.getByRole("textbox", { name: "城市", exact: true }).inputValue(), "杭州");
        assert.equal(writes, 0);
        assert.equal((await province.innerText()).trim(), "California");
        await editor.getByRole("textbox", { name: "城市", exact: true }).fill("San Francisco");
        await editor.getByRole("textbox", { name: "地址", exact: true }).fill("测试门牌 2 号");
        const ready = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === apiPath);
        if (width === 1440) await editor.getByRole("textbox", { name: "地址", exact: true }).press("Control+Enter");
        else {
          const rect = await editor.boundingBox();
          assert(rect);
          const point = [
            { x: 5, y: 5 },
            { x: width - 5, y: 5 },
            { x: width - 5, y: 830 },
          ].find((p) => p.x < rect.x || p.x > rect.x + rect.width || p.y < rect.y || p.y > rect.y + rect.height);
          assert(point);
          await page.mouse.click(point.x, point.y);
        }
        const saved = await ready;
        assert.equal(saved.status(), 200, await saved.text());
        assert.deepEqual(saved.request().postDataJSON(), { country: "US", state: "US-CA", city: "San Francisco", address: "测试门牌 2 号" });
        await editor.waitFor({ state: "hidden" });
        assert.equal(writes, 1);

        const after = await page.request.get(new URL(apiPath, base).href, { headers });
        assert.deepEqual((({ country, state, city, address }) => ({ country, state, city, address }))((await after.json()).data), {
          country: "US",
          state: "US-CA",
          city: "San Francisco",
          address: "测试门牌 2 号",
        });
        await page.reload();
        await trigger.getByText(/California/).waitFor();
        page.off("request", count);
        console.log(`✓ ${object} ${width}px：切国家及搜索省州，结果不会串到旧关键词，取消不写，确认后一次保存`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
