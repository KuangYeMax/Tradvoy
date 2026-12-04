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
      const leadPath = "/v1/records/leads";
      const created = await page.request.post(new URL(leadPath, base).href, { headers, data: { name: "跟进对照 " + width, source: "website" } });
      assert.equal(created.status(), 201, await created.text());
      const { data } = (await created.json()) as { data: { id: string; statusId: string } };
      const options = await page.request.get(new URL("/v1/options?set=leadStatus", base).href, { headers });
      const { data: statuses } = (await options.json()) as { data: { id: string; key: string }[] };
      const working = statuses.find((status) => status.key === "working");
      assert(working && working.id !== data.statusId);
      await page.goto(new URL("/leads/" + data.id, base).href);
      const input = page.getByRole("textbox", { name: "写评论…" });
      await input.fill("约好周三回访 " + width);
      const saved = page.waitForResponse((res) => res.request().method() === "POST" && new URL(res.url()).pathname === leadPath + "/" + data.id + "/comments");
      const send = page.getByRole("button", { name: "发送", exact: true });
      if (width === 390) await send.tap();
      else await send.click();
      assert.equal((await saved).status(), 201);
      await page.getByText("跟进中", { exact: true }).first().waitFor();
      await page
        .getByText("约好周三回访 " + width, { exact: true })
        .first()
        .waitFor();
      const reread = await page.request.get(new URL(leadPath + "/" + data.id, base).href, { headers });
      assert.equal((await reread.json()).data.statusId, working.id);
      console.log("✓ 线索评论 " + width + "px：发送后不刷新，状态变跟进中且读回一致");
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
