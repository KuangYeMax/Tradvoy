// 运行：服务跑在 TV_BASE（默认 8817）。状态规则的真浏览器核对：详情改无效弹原因框（取消不改）、
// 「已转化」不在可选里、看板拖到输单弹原因框、拖到暂停可填恢复日期、批量改流失弹原因框、新建线索表单没有状态。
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
type One = { data: Record<string, string | null> & { id: string } };
const post = async (p: string, b: unknown) => (await fetch(`${base}${p}`, { method: "POST", headers: h, body: JSON.stringify(b) })).json() as Promise<One>;
const get = async (p: string) => (await fetch(`${base}${p}`, { headers: h })).json() as Promise<One>;
const tag = `状态${Date.now() % 100000}`;
const lead = await post("/v1/records/leads", { name: `${tag} 线索`, source: "exhibition" });
const co = await post("/v1/records/companies", { name: `${tag} 公司`, source: "website" });
const opp = await post("/v1/records/opportunities", { name: `${tag} 商机`, companyId: co.data.id, source: "website", currency: "USD", amount: 1200 });

const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
await ctx.addCookies([{ name: cookie.split("=")[0]!, value: cookie.split("=").slice(1).join("="), url: base }]);
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const dialog = page.getByRole("dialog");
/** 看板很宽，目标列常在视野外：用同一个 DataTransfer 依次派发 dragstart / dragover / drop（走的是同一套处理函数）。 */
async function drag(card: ReturnType<typeof page.locator>, column: string) {
  const dt = await page.evaluateHandle(() => new DataTransfer());
  const target = page.getByRole("region", { name: column });
  await card.dispatchEvent("dragstart", { dataTransfer: dt });
  await target.dispatchEvent("dragover", { dataTransfer: dt });
  await target.dispatchEvent("drop", { dataTransfer: dt });
  await card.dispatchEvent("dragend", { dataTransfer: dt });
}

// 新建线索表单不再有状态（L-03）
await page.goto(`${base}/leads`);
await page.getByRole("button", { name: "新建线索" }).click();
await dialog.getByRole("textbox", { name: "姓名", exact: true }).waitFor();
if (await dialog.getByRole("combobox", { name: "状态" }).count()) throw new Error("新建线索表单还有状态");
ok("新建线索表单没有状态（固定新线索）");
await page.keyboard.press("Escape");

// 详情改无效：弹原因框；取消不改；「已转化」不在选项里
await page.goto(`${base}/leads/${lead.data.id}`);
await page.getByRole("button", { name: "状态" }).click();
await page.getByRole("combobox", { name: "状态" }).click();
const names = await page.getByRole("option").allInnerTexts();
if (names.some((n) => n.includes("已转化"))) throw new Error(`可选状态里有已转化：${names.join("、")}`);
ok(`可选状态：${names.join("、")}（没有已转化）`);
await page.getByRole("option", { name: "无效" }).click();
await dialog.getByText("改成「无效」").waitFor();
if (!(await dialog.getByRole("button", { name: "确定" }).isDisabled())) throw new Error("没选原因也能确定");
await page.screenshot({ path: `${shots}/状态-线索改无效选原因.png` });
await dialog.getByRole("button", { name: "取消" }).click();
if ((await get(`/v1/records/leads/${lead.data.id}`)).data.statusId !== lead.data.statusId) throw new Error("取消后状态被改了");
ok("改无效弹原因框，没选原因不能确定，取消不改");
await page.getByRole("button", { name: "状态" }).click();
await page.getByRole("combobox", { name: "状态" }).click();
await page.getByRole("option", { name: "无效" }).click();
await dialog.getByRole("combobox").click();
await page.getByRole("option").first().click();
await dialog.getByRole("button", { name: "确定" }).click();
await page.getByText("无效原因").first().waitFor();
const after = (await get(`/v1/records/leads/${lead.data.id}`)).data;
if (!after.invalidReasonId) throw new Error("无效原因没保存");
await page.screenshot({ path: `${shots}/状态-线索无效带原因.png` });
ok("选原因后改成无效，右侧出现「无效原因」");

// 看板拖到输单：弹原因框
await page.goto(`${base}/opportunities?view=kanban&q=${encodeURIComponent(tag)}`);
const card = page.locator("[data-slot=card]", { hasText: `${tag} 商机` });
await card.waitFor();
await drag(card, "输单");
await dialog.getByText("改成「输单」").waitFor();
await dialog.getByRole("button", { name: "取消" }).click();
await page
  .getByRole("region", { name: "初步接触" })
  .locator("[data-slot=card]", { hasText: `${tag} 商机` })
  .waitFor();
if ((await get(`/v1/records/opportunities/${opp.data.id}`)).data.stageId !== opp.data.stageId) throw new Error("看板取消后阶段被改了");
ok("看板拖到输单弹原因框，取消后留在原列");
await drag(card, "输单");
await dialog.getByText("改成「输单」").waitFor();
await dialog.getByRole("combobox").click();
await page.getByRole("option").first().click();
await page.waitForTimeout(250); // 等确定按钮从禁用过渡完
await page.screenshot({ path: `${shots}/状态-看板拖到输单选原因.png` });
await dialog.getByRole("button", { name: "确定" }).click();
await page.getByText("已移到「输单」").waitFor();
const lost = (await get(`/v1/records/opportunities/${opp.data.id}`)).data;
if (!lost.lostReasonId) throw new Error("输单原因没保存");
ok("看板拖到输单，选原因后移过去");

// 拖到暂停：原因 + 恢复日期
await drag(card, "暂停");
await dialog.getByText("改成「暂停」").waitFor();
await dialog.getByRole("combobox").click();
await page.getByRole("option").first().click();
await dialog.getByLabel("恢复跟进日期").fill("2027-01-15");
await page.waitForTimeout(250);
await page.screenshot({ path: `${shots}/状态-看板拖到暂停.png` });
await dialog.getByRole("button", { name: "确定" }).click();
await page.getByText("已移到「暂停」").waitFor();
const paused = (await get(`/v1/records/opportunities/${opp.data.id}`)).data;
if (paused.resumeAt !== "2027-01-15" || paused.lostReasonId || !paused.pauseReasonId) throw new Error(`暂停不对：${JSON.stringify(paused)}`);
ok("拖到暂停，恢复日期 2027-01-15 原样保存，输单原因已清掉");

// 批量改流失：弹原因框
await page.goto(`${base}/companies?bulk=1&q=${encodeURIComponent(tag)}`);
await page.getByRole("checkbox", { name: `${tag} 公司` }).click();
await page.getByRole("button", { name: /改状态/ }).click();
await page.getByRole("menuitem", { name: "流失客户" }).click();
await dialog.getByText("改成「流失客户」").waitFor();
await dialog.getByRole("combobox").click();
await page.getByRole("option").first().click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${shots}/状态-批量改流失选原因.png` });
await dialog.getByRole("button", { name: "确定" }).click();
await page.getByText("已处理 1 条").waitFor();
if (!(await get(`/v1/records/companies/${co.data.id}`)).data.churnReasonId) throw new Error("流失原因没保存");
ok("批量改流失，选原因后生效");

// 新建商机选暂停：表单出现「暂停原因」（必填）和「恢复跟进日期」；不填原因提交被拦，填了才建成（#4 复审 7356351289）
await page.goto(`${base}/opportunities?q=${encodeURIComponent(tag)}`);
await page.getByRole("button", { name: "新建商机" }).click();
await dialog.getByRole("textbox", { name: "名称", exact: true }).fill(`${tag} 新建暂停`);
await dialog.getByRole("combobox", { name: "公司名" }).click();
await page.getByPlaceholder("搜索").last().fill(tag);
await page.getByRole("option", { name: `${tag} 公司` }).click();
await dialog.getByRole("combobox", { name: "来源" }).click();
await page.getByRole("option", { name: "官网" }).click();
await dialog.getByRole("combobox", { name: "币种" }).click();
await page.getByRole("option", { name: /USD/ }).first().click();
await dialog.getByRole("combobox", { name: "阶段" }).click();
await page.getByRole("option", { name: "暂停" }).click();
await dialog.getByText("暂停原因 *").waitFor();
await dialog.getByLabel("恢复跟进日期").waitFor();
await dialog.getByRole("button", { name: "创建" }).click();
await dialog.locator("label", { hasText: "暂停原因" }).getByText("必填").waitFor();
if ((await dialog.getByText("必填").count()) !== 1) throw new Error("除暂停原因外还有别的必填没填");
await page.waitForTimeout(250);
await page.screenshot({ path: `${shots}/状态-新建商机选暂停.png` });
await dialog.getByRole("combobox", { name: "暂停原因" }).click();
await page.getByRole("option").first().click();
await dialog.getByLabel("恢复跟进日期").fill("2027-02-01");
await dialog.getByRole("button", { name: "创建" }).click();
await page.waitForURL(/\/opportunities\/[0-9a-f-]{36}$/);
const created = (await get(`/v1/records/opportunities/${page.url().split("/").pop()}`)).data;
if (!created.pauseReasonId || created.resumeAt !== "2027-02-01") throw new Error(`新建暂停不对：${JSON.stringify(created)}`);
ok("新建商机选暂停：出现暂停原因（必填）和恢复日期，填了才建成");

// 新建公司选流失客户：出现流失原因
await page.goto(`${base}/companies`);
await page.getByRole("button", { name: "新建公司" }).click();
await dialog.getByRole("combobox", { name: "状态" }).click();
await page.getByRole("option", { name: "流失客户" }).click();
await dialog.getByText("流失原因 *").waitFor();
await dialog.getByRole("combobox", { name: "状态" }).click();
await page.getByRole("option", { name: "潜在客户" }).click();
if (await dialog.getByText("流失原因 *").count()) throw new Error("改回潜在客户后流失原因还在");
ok("新建公司选流失客户出现流失原因，改回就消失");
await page.keyboard.press("Escape");

if (errors.length) throw new Error(`页面报错：${errors.join("; ")}`);
await browser.close();
