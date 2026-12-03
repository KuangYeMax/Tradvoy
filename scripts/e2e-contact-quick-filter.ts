import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本机服务");
const executablePath = process.env.TV_CHROME;
assert(executablePath);
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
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
      const company = await page.request.post(new URL("/v1/records/companies", base).href, {
        headers,
        data: { name: "筛选参照公司 " + width, source: "website" },
      });
      assert.equal(company.status(), 201, await company.text());
      const { id: companyId } = (await company.json()).data as { id: string };
      async function create(label: string, employed: boolean, source: string) {
        const res = await page.request.post(new URL("/v1/records/contacts", base).href, {
          headers,
          data: { name: label + " " + width, companyId, gender: "unknown", employed, source },
        });
        assert.equal(res.status(), 201, await res.text());
        return ((await res.json()) as { data: { id: string } }).data.id;
      }
      const active = await create("合成在职联系人", true, "website");
      const former = await create("合成离职联系人", false, "exhibition");
      await page.goto(new URL("/contacts", base).href);
      const activeRow = page.locator(`a[href="/contacts/${active}"]`);
      const formerRow = page.locator(`a[href="/contacts/${former}"]`);
      await activeRow.waitFor();
      await formerRow.waitFor();
      const trigger = page.getByRole("button", { name: "筛选", exact: true });
      const input = page.getByRole("textbox", { name: "在联系人中筛选…" });
      const open = async () => {
        if (width < 500) await trigger.tap();
        else await page.keyboard.press("/");
        await input.waitFor();
      };
      const menu = input.locator('xpath=ancestor::*[@role="menu"][1]');
      await open();
      const box = (await menu.boundingBox())!;
      assert(box.width <= 250 && box.x >= 0 && box.x + box.width <= width + 1);
      assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["负责人", "在职", "来源"]);
      const pick = async (employed: boolean, expected: string) => {
        const item = page.getByRole("menuitem", { name: "在职", exact: true });
        if (width < 500) await item.tap();
        else await item.press("ArrowRight");
        const result = page.waitForResponse((res) => {
          const url = new URL(res.url());
          return (
            url.pathname === "/v1/records/contacts" &&
            (JSON.parse(url.searchParams.get("filter") ?? "{}").employed as string[] | undefined)?.[0] === String(employed)
          );
        });
        const radio = page.getByRole("menuitemradio", { name: employed ? "是" : "否", exact: true });
        if (width < 500) await radio.tap();
        else await radio.press("Enter");
        const res = await result;
        assert.equal(res.status(), 200, await res.text());
        const { data } = (await res.json()) as { data: { id: string }[] };
        assert(data.some((r) => r.id === expected));
        assert(!data.some((r) => r.id === (employed ? former : active)));
        if ((await trigger.getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");
      };
      await pick(true, active);
      await formerRow.waitFor({ state: "hidden" });
      await open();
      await pick(false, former);
      await activeRow.waitFor({ state: "hidden" });
      await open();
      await input.fill("合成离职联系人");
      await input.press("Enter");
      await page.waitForURL((url) => url.searchParams.get("q") === "合成离职联系人");
      const url = new URL(page.url());
      assert.deepEqual(JSON.parse(url.searchParams.get("f") ?? "{}"), { employed: ["false"] });
      await formerRow.waitFor();
      await open();
      await page.getByRole("menuitem", { name: "清除筛选", exact: true }).click();
      await page.waitForURL((u) => !u.searchParams.get("q") && !u.searchParams.get("f"));
      await activeRow.waitFor();
      await formerRow.waitFor();

      await page.getByRole("button", { name: "高级筛选", exact: true }).click();
      await page.getByRole("button", { name: "应用", exact: true }).waitFor();
      console.log(`✓ 联系人普通筛选 ${width}px：窄菜单、键盘或触屏、在职/离职立即生效、组合词和清除、高级筛选保留`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
