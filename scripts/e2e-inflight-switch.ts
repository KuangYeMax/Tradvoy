// PR #3 复审：切公司时旧请求还在途，晚到的旧公司响应不能写进新公司的缓存。全程同一个页面会话（不整页刷新，内存缓存一直在）。
// 1) 同一标签页：在 A 的公司信息页改名并保存，压住 PATCH 响应 → 切到 B → 放行旧响应 → 站内导航回公司信息页，名称必须正好是 B 的名称。
// 2) 双标签页：标签页 2 停在公司信息页，标签页 1 切公司；标签页 2 跟着切过去后站内导航到公司信息页，名称正好是新公司的。
// 运行：服务在 TV_BASE（默认 8817），库 TV_DB（默认 tradvoy_dev），admin.a 在两家公司都是管理员。结束时把 A 的名称改回去。
import { homedir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { adminClient } from "../server/db/pool.ts";
const base = process.env.TV_BASE ?? "http://localhost:8817";
const dbName = process.env.TV_DB ?? "tradvoy_dev";
const shots = process.env.TV_SHOTS ?? "docs/screenshots";
const fail = (m: string) => {
  throw new Error(m);
};
const pg = adminClient(dbName);
await pg.connect();
const names = Object.fromEntries((await pg.query<{ id: string; name: string }>("SELECT id, name FROM app.tenants")).rows.map((r) => [r.id, r.name]));
const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
ctx.setDefaultTimeout(15_000);
const errors: string[] = [];
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
const patches: string[] = [];
ctx.on("request", (r) => {
  if (r.method() === "PATCH" && r.url().endsWith("/v1/tenant")) patches.push(r.headers()["x-tenant-id"] ?? "-");
});
const original = { ...names };
const restore = async () => {
  for (const [id, name] of Object.entries(original)) await pg.query("UPDATE app.tenants SET name = $2 WHERE id = $1", [id, name]);
};
await page.goto(`${base}/login`);
await page.fill("input[name=identifier]", "admin.a@tradvoy.local");
await page.fill("input[name=password]", "Tradvoy#2026");
await page.keyboard.press("Enter");
await page.waitForURL((u) => !u.pathname.startsWith("/login"));
const header = (p: Page) => p.locator("button[aria-label=切换公司] span").first().innerText();
const nameBox = (p: Page) => p.getByText("公司名称", { exact: true }).locator("..").locator("input");
/** 站内导航到公司信息页（顶栏公司菜单 →「公司信息」），不整页刷新。 */
async function openCompany(p: Page) {
  await p.click("button[aria-label=切换公司]");
  await p.locator(".tv-menu-item", { hasText: "公司信息" }).click();
  await p.waitForURL((u) => u.pathname === "/settings/company");
  await nameBox(p).waitFor();
  await p.waitForLoadState("networkidle");
}
async function switchTo(p: Page, from: string): Promise<string> {
  await p.click("button[aria-label=切换公司]");
  const items = p.locator(".tv-menu-item");
  await items.first().waitFor();
  for (let i = 0; i < (await items.count()); i++) {
    const text = (await items.nth(i).innerText()).trim();
    const t = Object.values(names).find((n) => text.includes(n));
    if (t && t !== from && !text.includes(from)) {
      await items.nth(i).click();
      await p.waitForFunction((a) => !document.querySelector("button[aria-label=切换公司] span")?.textContent?.includes(a), from);
      return t;
    }
  }
  return fail(`没有第二家公司可切：${(await items.allInnerTexts()).join(" | ")}`);
}

// ── 1) 同一标签页，旧响应在途 ──
await openCompany(page);
await page.evaluate(() => ((window as unknown as { tvSame: number }).tvSame = 1)); // 整页刷新会丢掉这个标记
const nameA = await header(page);
const aId = Object.keys(names).find((k) => names[k] === nameA)!;
const changed = `${nameA}（在途改名）`;
await nameBox(page).fill(changed);
let release!: () => void;
const gate = new Promise<void>((ok) => (release = ok));
let delivered!: () => void;
const late = new Promise<void>((ok) => (delivered = ok));
await page.route("**/v1/tenant", async (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  const res = await route.fetch(); // 服务端已按 A 保存
  await gate; // 响应压着，等切完公司再放
  await route.fulfill({ response: res });
  delivered();
});
await page.getByRole("button", { name: /保存/ }).first().click();
const nameB = await switchTo(page, nameA);
release();
await late; // 旧公司的响应已交给页面
await page.waitForTimeout(500);
await openCompany(page);
const shown = await nameBox(page).inputValue();
const same = await page.evaluate(() => (window as unknown as { tvSame?: number }).tvSame === 1);
console.log(`同一标签页：切到「${nameB}」，旧响应放行后公司信息页名称「${shown}」，未整页刷新：${same}`);
if (!same) fail("中途整页刷新了，测不出内存缓存");
if (shown !== nameB) fail(`公司信息页名称应为「${nameB}」，实际「${shown}」`);
const savedA = (await pg.query<{ name: string }>("SELECT name FROM app.tenants WHERE id = $1", [aId])).rows[0]!.name;
if (savedA !== changed) fail(`A 公司的保存应已生效（${savedA}）`);
await page.screenshot({ path: `${shots}/审查3-1-切换时旧请求在途.png` });
await page.unroute("**/v1/tenant");

// ── 2) 双标签页 ──
const tab2 = await ctx.newPage();
tab2.on("pageerror", (e) => errors.push(e.message));
await tab2.goto(`${base}/settings/company`);
await nameBox(tab2).waitFor();
const before2 = await header(tab2);
if (before2 !== nameB) fail(`标签页 2 打开时应在「${nameB}」`);
const nameC = await switchTo(page, nameB); // 标签页 1 切回 A
await tab2.waitForFunction((b) => !document.querySelector("button[aria-label=切换公司] span")?.textContent?.includes(b), before2);
await tab2.waitForLoadState("networkidle");
await openCompany(tab2);
const shown2 = await nameBox(tab2).inputValue();
console.log(`双标签页：标签页 1 切到「${nameC}」，标签页 2 公司信息页名称「${shown2}」`);
if (shown2 !== names[aId] && shown2 !== changed) fail(`标签页 2 名称应为 A 的名称，实际「${shown2}」`);
if (shown2 === nameB) fail("标签页 2 还显示旧公司");
await tab2.screenshot({ path: `${shots}/审查3-2-双标签切公司.png` });

if (patches.length !== 1 || patches[0] !== aId) fail(`保存公司资料的请求应只有一次且属于 A：${patches.join(",")}`);
await restore();
await pg.end();
await browser.close();
if (errors.length) fail(`页面报错：${errors.join(" | ")}`);
console.log("✓ 在途切换、双标签页都只显示当前公司的数据");
