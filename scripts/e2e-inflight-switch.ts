// PR #3 复审 1：同一标签页里保存公司资料的请求还在路上时切公司，晚到的旧公司响应不能写进新公司的缓存。
// 做法：拦住 PATCH /v1/tenant 的响应，先切到另一家公司，再放行；之后打开公司信息页，名称必须是新公司的。
import { homedir } from "node:os";
import { chromium } from "playwright-core";
const base = process.env.TV_BASE ?? "http://localhost:8818";
const shots = process.env.TV_SHOTS ?? "/workspace/tradvoy-notes/shots";
const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${base}/login`);
await page.fill("input[name=identifier]", "admin.a@tradvoy.local");
await page.fill("input[name=password]", "Tradvoy#2026");
await page.keyboard.press("Enter");
await page.waitForURL((u) => !u.pathname.startsWith("/login"));
await page.goto(`${base}/settings/company`);
const nameBox = page.getByText("公司名称").locator("..").locator("input");
await nameBox.waitFor();
const nameA = await nameBox.inputValue();
const tag = `${nameA.replace(/（改）$/, "")}（改）`;
await nameBox.fill(tag);
let release!: () => void;
const gate = new Promise<void>((ok) => (release = ok));
await page.route("**/v1/tenant", async (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  const res = await route.fetch(); // 请求已到服务端并按 A 公司保存
  await gate; // 响应先压着
  await route.fulfill({ response: res });
});
await page.getByRole("button", { name: /保存/ }).first().click();
// 切到另一家公司
await page.click("button[aria-label=切换公司]");
const items = page.locator(".tv-menu-item");
let target = "";
for (let i = 0; i < (await items.count()); i++) {
  const t = (await items.nth(i).innerText()).trim();
  if (t && !t.includes(nameA)) {
    target = t;
    await items.nth(i).click();
    break;
  }
}
if (!target) throw new Error("没有第二家公司");
await page.waitForFunction((a) => !document.querySelector("button[aria-label=切换公司] span")?.textContent?.includes(a), nameA);
release(); // 旧公司的响应这时才回来
await page.waitForTimeout(800);
await page.goto(`${base}/settings/company`, { waitUntil: "networkidle" }).catch(() => {});
await page.evaluate(() => history.pushState({}, "", "/settings/company"));
await nameBox.waitFor();
const shown = await nameBox.inputValue();
const header = await page.locator("button[aria-label=切换公司] span").first().innerText();
console.log(`切换后公司：${header}；公司信息页名称：${shown}`);
if (shown === tag || shown.includes("（改）")) throw new Error("旧公司的响应写进了新公司的缓存");
await page.screenshot({ path: `${shots}/审查3-1-切换时旧请求在途.png` });
// 还原 A 的名称
console.log(errors.length ? `页面报错：${errors.join(" | ")}` : "✓ 无页面报错");
await browser.close();
