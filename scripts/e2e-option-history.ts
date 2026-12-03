import assert from "node:assert/strict";
import pg from "pg";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本地服务");
assert.equal(process.env.TV_PGHOST, "127.0.0.1");
assert.equal(process.env.TV_DB, "tradvoy_saved_picker");
const pgPort = Number(process.env.TV_PGPORT);
assert(pgPort >= 55622 && pgPort <= 55650);
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请指定 Chromium");
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const db = new pg.Client({ host: "127.0.0.1", port: pgPort, user: "postgres", database: process.env.TV_DB });
await db.connect();
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const auth = await page.request.post(new URL("/v1/auth/login", base).href, { data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD } });
      assert.equal(auth.status(), 200);
      const { tenant } = (await auth.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const old = "变更时的选项名 " + width;
      const current = "现在的选项名 " + width;
      const { rows } = await db.query<{ id: string }>(
        "insert into app.options(tenant_id, set_key, key, label, sort) values ($1, 'leadStatus', $2, $3, 900) returning id",
        [tenant.id, "histCaption" + width, old],
      );
      const option = rows[0]!.id;
      const made = await page.request.post(new URL("/v1/records/leads", base).href, { headers, data: { name: "选项历史 " + width, source: "website" } });
      assert.equal(made.status(), 201, await made.text());
      const { id } = (await made.json()).data as { id: string };
      const moved = await page.request.patch(new URL("/v1/records/leads/" + id, base).href, { headers, data: { statusId: option } });
      assert.equal(moved.status(), 200, await moved.text());
      await db.query("update app.options set label = $1 where tenant_id = $2 and id = $3", [current, tenant.id, option]);
      await page.goto(new URL("/leads/" + id, base).href);
      await page.getByText(new RegExp("→ " + old)).waitFor();
      await page.getByText(current, { exact: true }).first().waitFor();
      console.log(`✓ ${width}px：详情显示新名称，动态仍保留变更时的旧名称`);
    } finally {
      await page.close();
    }
  }
} finally {
  await db.end();
  await browser.close();
}
