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
      const color = async (value: string | null) => {
        const write = await page.request.patch(new URL("/v1/options/" + item.id + "/color", base).href, { headers, data: { color: value } });
        assert.equal(write.status(), 200, await write.text());
      };
      await check("info");
      await color("purple");
      await check("ai");
      await color(null);
      await check("info");
      console.log(`✓ ${width}px：已有记录的状态徽标按真实 API 改色，清除后恢复默认`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
