import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本地服务");
const executablePath = process.env.TV_CHROME;
assert(executablePath);
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: { identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD },
      });
      assert.equal(login.status(), 200);
      await page.goto(new URL("/settings/options", base).href);
      await page.getByRole("heading", { name: "选项配置", exact: true }).waitFor();
      const row = page.locator("tbody tr");
      const label = async (i: number) =>
        row
          .nth(i)
          .getByRole("button", { name: /^下移 / })
          .getAttribute("aria-label")
          .then((s) => s!.slice(3));
      const change = async (perform: () => Promise<void>, placement: "after" | "before") => {
        const written = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.endsWith("/order"));
        await perform();
        const res = await written;
        assert.equal(res.status(), 200);
        assert.equal(res.request().postDataJSON().placement, placement);
        assert.deepEqual(await res.json(), { changed: true });
      };

      await row
        .nth(1)
        .getByRole("button", { name: /^上移 / })
        .waitFor();
      const first = await label(0);
      const second = await label(1);
      assert(
        await row
          .first()
          .getByRole("button", { name: /^上移 / })
          .isDisabled(),
      );
      await change(async () => {
        if (width === 1440) await row.first().locator("[data-option-grip]").dragTo(row.nth(1).locator("td").first());
        else {
          const down = row.first().getByRole("button", { name: "下移 " + first, exact: true });
          await down.focus();
          await down.press("Enter");
        }
      }, "after");
      await row
        .first()
        .getByRole("button", { name: "下移 " + second, exact: true })
        .waitFor();
      await page.reload();
      await row
        .nth(1)
        .getByRole("button", { name: "上移 " + first, exact: true })
        .waitFor();

      await page.goto(new URL("/opportunities", base).href);
      await page.getByRole("button", { name: "新建商机" }).click();
      await page.getByRole("dialog").getByRole("combobox", { name: "阶段" }).click();
      const options = page.getByRole("option");
      await options.first().waitFor();
      assert((await options.nth(0).textContent())?.includes(second));
      assert((await options.nth(1).textContent())?.includes(first));

      await page.goto(new URL("/settings/options", base).href);
      await change(
        async () =>
          row
            .nth(1)
            .getByRole("button", { name: "上移 " + first, exact: true })
            .click(),
        "before",
      );
      await row
        .first()
        .getByRole("button", { name: "下移 " + first, exact: true })
        .waitFor();
      if (process.env.TV_TEST_OPTION_PAGING === "1") {
        // 隔离库中预先为 A 公司「无效原因」插入测试选项，令其超过一页。
        await page.getByRole("navigation", { name: "选项组", exact: true }).getByRole("button", { name: "无效原因", exact: true }).click();
        await page.getByRole("button", { name: "下一页", exact: true }).waitFor();
        assert.equal(await row.count(), 20);
        const boundary = await label(19);
        const requested = page.waitForResponse((r) => {
          const u = new URL(r.url());
          return r.request().method() === "GET" && u.pathname === "/v1/options/manage" && u.searchParams.get("page") === "2";
        });
        await change(
          async () =>
            row
              .last()
              .getByRole("button", { name: "下移 " + boundary, exact: true })
              .click(),
          "after",
        );
        assert.equal((await requested).status(), 200);
        await page.getByRole("button", { name: "下一页", exact: true }).click();
        const back = row.first().getByRole("button", { name: "上移 " + boundary, exact: true });
        await back.waitFor();
        await change(async () => back.click(), "before");
        await page.getByRole("button", { name: "上一页", exact: true }).click();
        await row
          .last()
          .getByRole("button", { name: "下移 " + boundary, exact: true })
          .waitFor();
        console.log(`✓ ${width}px：真实分页，页末下移、页首上移均跨页保存`);
      }
      console.log(`✓ ${width}px：${width === 1440 ? "拖拽" : "键盘"}下移、刷新和新建商机下拉保持顺序，按钮上移恢复`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
