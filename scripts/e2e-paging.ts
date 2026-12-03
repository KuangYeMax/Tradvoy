// 运行：服务跑在 TV_BASE（默认 8817，pnpm seed && pnpm seed:demo），TV_SHOTS=docs/screenshots 可改截图目录。
// #4 审查 5 的真浏览器核对：看板「加载更多」、看板按状态筛选只出所选列的卡片、关联下拉远程搜索、动态加载更多。
import { homedir } from "node:os";
import { chromium } from "playwright-core";
const base = process.env.TV_BASE ?? "http://localhost:8817";
const shots = process.env.TV_SHOTS ?? "/workspace/tradvoy-notes/shots";
const ok = (m: string) => console.log(`✓ ${m}`);
const login = await fetch(`${base}/v1/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier: "admin.a@tradvoy.local", password: "Tradvoy#2026" }),
});
const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
const me = (await (await fetch(`${base}/v1/auth/me`, { headers: { cookie } })).json()) as { tenant: { id: string } };
const h = { cookie, "content-type": "application/json", "x-tenant-id": me.tenant.id };
const post = async (p: string, b: unknown) =>
  (await fetch(`${base}${p}`, { method: "POST", headers: h, body: JSON.stringify(b) })).json() as Promise<{ data: { id: string; statusId: string } }>;
const tag = `翻页${Date.now() % 100000}`;
const ids: string[] = [];
for (let i = 0; i < 60; i++) ids.push((await post("/v1/records/leads", { name: `${tag}-${String(i).padStart(2, "0")}`, source: "exhibition" })).data.id);
const co = await post("/v1/records/companies", { name: `${tag} 远程搜索公司`, source: "website" });
for (let i = 0; i < 55; i++) await fetch(`${base}/v1/records/leads/${ids[0]}`, { method: "PATCH", headers: h, body: JSON.stringify({ city: `城市${i}` }) });

const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
await ctx.addCookies([{ name: cookie.split("=")[0]!, value: cookie.split("=").slice(1).join("="), url: base }]);
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));

await page.goto(`${base}/leads?view=kanban&q=${encodeURIComponent(tag)}`);
const col = page.locator("section[aria-label]").first();
await col.getByText(`${tag}-`).first().waitFor();
const before = await col.locator("[data-slot=card]").count();
await col.getByRole("button", { name: /加载更多/ }).click();
await page.waitForFunction((n) => document.querySelector("section[aria-label]")!.querySelectorAll("[data-slot=card]").length > n, before);
const after = await col.locator("[data-slot=card]").count();
ok(`看板列加载更多：${before} → ${after}`);
await page.screenshot({ path: `${shots}/审查5-看板加载更多.png` });

const first = await col.getAttribute("aria-label");
const status = (await (await fetch(`${base}/v1/records/leads/${ids[1]}`, { headers: h })).json()).data.statusId as string;
await page.goto(`${base}/leads?view=kanban&q=${encodeURIComponent(tag)}&filter=${encodeURIComponent(JSON.stringify({ statusId: [status] }))}`);
await page.locator("[data-slot=card]").first().waitFor();
const cols = await page
  .locator("section[aria-label]")
  .evaluateAll((els) => els.map((e) => [e.getAttribute("aria-label"), e.querySelectorAll("[data-slot=card]").length]));
const withCards = cols.filter(([, n]) => (n as number) > 0).map(([l]) => l);
if (withCards.length !== 1 || withCards[0] !== first) throw new Error(`筛选后有卡片的列不对：${JSON.stringify(cols)}`);
ok(`看板筛选状态后只有「${first}」列有卡片`);
await page.screenshot({ path: `${shots}/审查5-看板筛选.png` });

await page.goto(`${base}/contacts`);
await page.getByRole("button", { name: "新建联系人" }).click();
const dlg = page.getByRole("dialog");
await dlg
  .getByRole("combobox", { name: /所属公司|公司/ })
  .first()
  .click();
await page.getByPlaceholder("搜索").fill(`${tag} 远程`);
await page.getByRole("option", { name: `${tag} 远程搜索公司` }).waitFor();
ok("关联下拉远程搜索能找到新建的公司");
await page.screenshot({ path: `${shots}/审查5-关联远程搜索.png` });
await page.keyboard.press("Escape");

await page.goto(`${base}/leads/${ids[0]}`);
await page
  .getByText("城市54")
  .first()
  .waitFor()
  .catch(() => {});
const items = () => page.locator("ol li").count();
const n1 = await items();
await page.getByRole("button", { name: "加载更多" }).last().click();
await page.waitForFunction((n) => document.querySelectorAll("ol li").length > n, n1);
ok(`动态加载更多：${n1} → ${await items()}`);
await page.screenshot({ path: `${shots}/审查5-动态加载更多.png`, fullPage: true });

await fetch(`${base}/v1/records/leads/bulk`, { method: "POST", headers: h, body: JSON.stringify({ ids, action: "delete" }) });
await fetch(`${base}/v1/records/companies/${co.data.id}`, { method: "DELETE", headers: h });
if (errors.length) throw new Error(`页面报错：${errors.join(" | ")}`);
ok("清理测试数据，无页面报错");
await browser.close();
