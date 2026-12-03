// 主要页面截图到 docs/screenshots/（服务需先在 TV_BASE 上跑着，默认 http://localhost:8817，用 pnpm seed 的演示账号）。
// 对照原版的并排图由 scripts/design/side_by_side.py 生成。
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = process.env.TV_BASE ?? "http://localhost:8817";
const out = "docs/screenshots";
const executablePath = process.env.TV_CHROME ?? `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${out}/${name}.png`);
}

async function login(page: Page, identifier: string) {
  await page.goto(`${base}/login`);
  await page.fill("input[name=identifier]", identifier);
  await page.fill("input[name=password]", DEMO_PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
const page = await ctx.newPage();

await page.goto(`${base}/login`);
await shot(page, "m1-01-登录");

await login(page, "admin.a@tradvoy.local");
await page.goto(`${base}/settings/users`);
await shot(page, "m1-02-设置-用户");
await page.goto(`${base}/settings/users?invite=1`);
await shot(page, "m1-03-用户管理-邀请成员");
await page.keyboard.press("Escape");
await page.goto(`${base}/settings`);
await shot(page, "m1-04-设置-通用");
await page.click("[role=switch]");
await shot(page, "m1-05-通用-启用审批确认");
await page.keyboard.press("Escape");
await page.goto(`${base}/settings/company`);
await shot(page, "m1-06-公司信息");
await page.click("[aria-label=切换公司]");
await shot(page, "m1-07-顶栏-切换公司");
await page.keyboard.press("Escape");
await page.goto(`${base}/profile`);
await shot(page, "m1-08-个人设置");
await page.goto(`${base}/profile/api-keys`);
await shot(page, "m1-09-个人设置-API密钥");
await page.goto(`${base}/leads`);
await shot(page, "m1-10-占位页");

await ctx.clearCookies();
await login(page, "platform@tradvoy.local");
await page.goto(`${base}/platform`);
await shot(page, "m1-11-平台-公司开通");

await browser.close();
