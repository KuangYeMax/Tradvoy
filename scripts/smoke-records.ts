// 记录页冒烟：真浏览器里走一遍新建、行内改状态、评论、批量改负责人、看板拖动、删除。服务要先跑在 TV_BASE 上（pnpm seed && pnpm seed:demo）。
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = process.env.TV_BASE ?? "http://localhost:8817";
const browser = await chromium.launch({ executablePath: process.env.TV_CHROME ?? `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const ok = (m: string) => console.log(`✓ ${m}`);
const name = `冒烟 ${Date.now()}`;

await page.goto(`${base}/login`);
await page.fill("input[name=identifier]", "admin.a@tradvoy.local");
await page.fill("input[name=password]", DEMO_PASSWORD);
await page.click("button[type=submit]");
await page.waitForURL((u) => !u.pathname.startsWith("/login"));

// 新建
await page.goto(`${base}/leads`);
await page.getByRole("button", { name: "新建线索" }).click();
await page.getByRole("dialog").getByRole("textbox", { name: "姓名", exact: true }).fill(name);
await page.getByRole("combobox", { name: "来源" }).click();
await page.getByRole("option", { name: "展会" }).click();
await page.getByRole("button", { name: "创建" }).click();
await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
await page.getByRole("heading", { level: 1 }).getByText(name).waitFor();
ok("新建线索后进入详情");

// 行内改状态
await page.getByRole("button", { name: "状态" }).click();
await page.getByRole("combobox", { name: "状态" }).click();
await page.getByRole("option", { name: "跟进中" }).click();
await page.getByText("更新状态").waitFor();
ok("行内改状态，时间线出现「更新状态」");

// 评论
await page.getByPlaceholder("写评论…").fill("冒烟评论");
await page.getByRole("button", { name: "发送" }).click();
await page.getByText("冒烟评论").last().waitFor();
ok("发表评论");

// 批量改负责人
await page.goto(`${base}/leads?bulk=1&q=${encodeURIComponent(name)}`);
await page.getByRole("checkbox", { name }).click();
await page.getByRole("button", { name: "改负责人" }).click();
await page.getByRole("menuitem", { name: "销售A" }).click();
await page.getByText("已处理 1 条").waitFor();
ok("批量改负责人");

// 看板拖动：从跟进中拖到培育中
await page.goto(`${base}/leads?view=kanban&q=${encodeURIComponent(name)}`);
const card = page.locator("[data-slot=card]", { hasText: name });
await card.dragTo(page.getByRole("region", { name: "培育中" }));
await page.getByText("已移到「培育中」").waitFor();
ok("看板拖动改状态");

// 删除（确认弹窗）
await card.click();
await page.getByRole("button", { name: "更多…" }).click();
await page.getByRole("menuitem", { name: /删除/ }).click();
await page.getByRole("dialog").getByRole("button", { name: "删除" }).click();
await page.waitForURL(/\/leads$/);
ok("删除后回到列表");

if (errors.length) throw new Error(`页面报错：${errors.join("; ")}`);
await browser.close();
