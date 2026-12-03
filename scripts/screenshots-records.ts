// 记录页截图到 docs/screenshots/（先 pnpm seed && pnpm seed:demo，服务跑在 TV_BASE 上）。和原版并排见 scripts/design/side_by_side.py。
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = process.env.TV_BASE ?? "http://localhost:8817";
const out = "docs/screenshots";
const executablePath = process.env.TV_CHROME ?? `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const only = process.argv[2];

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${out}/${name}.png`);
}
const go = async (page: Page, path: string) => {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState("networkidle");
};
const firstId = async (page: Page, object: string, name: string) => {
  const r = await page.request.get(`${base}/v1/records/${object}?q=${encodeURIComponent(name)}&pageSize=1`);
  return ((await r.json()) as { data: { id: string }[] }).data[0]!.id;
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
const page = await ctx.newPage();
await page.goto(`${base}/login`);
await page.fill("input[name=identifier]", "admin.a@tradvoy.local");
await page.fill("input[name=password]", DEMO_PASSWORD);
await page.click("button[type=submit]");
await page.waitForURL((u) => !u.pathname.startsWith("/login"));

const steps: [string, () => Promise<void>][] = [
  ["m1r-01-线索-列表", () => go(page, "/leads")],
  ["m1r-02-线索-看板", () => go(page, "/leads?view=kanban")],
  ["m1r-03-线索-详情", async () => go(page, `/leads/${await firstId(page, "leads", "Kevin Liang")}`)],
  ["m1r-04-公司-列表", () => go(page, "/companies")],
  ["m1r-05-公司-详情", async () => go(page, `/companies/${await firstId(page, "companies", "SF Express")}`)],
  ["m1r-06-联系人-列表", () => go(page, "/contacts")],
  ["m1r-07-联系人-详情", async () => go(page, `/contacts/${await firstId(page, "contacts", "Kevin Liang")}`)],
  ["m1r-08-商机-看板", () => go(page, "/opportunities")],
  ["m1r-09-商机-列表", () => go(page, "/opportunities?view=list")],
  ["m1r-10-商机-详情", async () => go(page, `/opportunities/${await firstId(page, "opportunities", "Outlet inspection")}`)],
  [
    "m1r-11-线索-筛选",
    async () => {
      await go(page, "/leads");
      await page.keyboard.press("/");
    },
  ],
  [
    "m1r-12-线索-按状态分组",
    async () => {
      await go(page, "/leads?group=statusId&sort=statusId");
      await page.getByRole("button", { name: "分组" }).click();
    },
  ],
  [
    "m1r-13-线索-列设置",
    async () => {
      await go(page, "/leads");
      await page.getByRole("button", { name: "列", exact: true }).click();
    },
  ],
  [
    "m1r-14-线索-批量",
    async () => {
      await go(page, "/leads?bulk=1");
      for (const n of ["Kevin Liang", "Chloe Adams", "Hannah Price"]) await page.getByRole("checkbox", { name: n, exact: false }).first().check();
    },
  ],
  [
    "m1r-15-线索-新建",
    async () => {
      await go(page, "/leads");
      await page.getByRole("button", { name: "新建线索" }).click();
    },
  ],
  [
    "m1r-16-下拉框",
    async () => {
      await go(page, `/leads/${await firstId(page, "leads", "Chloe Adams")}`);
      await page.getByRole("button", { name: "状态" }).click();
      await page.getByRole("combobox", { name: "状态" }).click();
    },
  ],
  [
    "m1r-17-确认弹窗",
    async () => {
      await go(page, `/leads/${await firstId(page, "leads", "Chloe Adams")}`);
      await page.getByRole("button", { name: "更多…" }).click();
      await page.getByRole("menuitem", { name: /删除/ }).click();
    },
  ],
  ["m1r-18-登录过的设备", () => go(page, "/profile")],
];
for (const [name, run] of steps) {
  if (only && !name.includes(only)) continue;
  await run();
  await shot(page, name);
  await page.keyboard.press("Escape");
}
await browser.close();
