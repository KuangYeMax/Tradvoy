// 本地真实浏览器，模拟 /v1 接口以控制请求完成顺序，不连接数据库。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:5817");
if (!["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("只允许本地测试服务");
const browser = await chromium.launch({ executablePath: process.env.TV_CHROMIUM });
try {
  const page = await browser.newPage({ locale: "zh-CN", viewport: process.env.TV_MOBILE ? { width: 390, height: 844 } : undefined });
  page.setDefaultTimeout(5_000);
  const appearance = { mode: "light", density: "compact" };
  const tenant = { id: "a", name: "测试公司", defaultLocale: "zh-CN" };
  let reads = 0;
  let releaseMode!: () => void;
  const holdMode = new Promise<void>((resolve) => (releaseMode = resolve));
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    switch (new URL(request.url()).pathname) {
      case "/v1/auth/me":
        reads++;
        return route.fulfill({
          json: {
            tenant,
            user: { id: "self", name: "测试用户", email: "agent@example.test", appearance, isPlatformAdmin: false },
            role: { key: "admin" },
            tenants: [{ ...tenant, roleName: "管理员" }],
          },
        });
      case "/v1/me": {
        const body = request.postDataJSON();
        assert.equal(request.method(), "PATCH");
        if (body.appearance?.mode) {
          assert.deepEqual(body, { appearance: { mode: "dark" } });
          await holdMode;
        } else {
          assert.deepEqual(body, { appearance: { density: "default" } });
        }
        Object.assign(appearance, body.appearance);
        return route.fulfill({ json: { ok: true } });
      }
      default:
        throw new Error(`未预期的接口：${request.url()}`);
    }
  });
  await page.goto(new URL("/profile/preferences", base).href);
  const field = (name: string) => page.getByRole("combobox", { name, exact: true });
  const mode = field("外观");
  const density = field("密度");
  await mode.click();
  await page.getByRole("option", { name: "深色", exact: true }).click();
  assert.equal(await mode.isDisabled(), true);
  assert.equal(await density.isEnabled(), true);
  const firstResponse = page.waitForResponse((r) => r.url().endsWith("/v1/me"));
  await density.click();
  await page.getByRole("option", { name: "宽松", exact: true }).click();
  assert.equal((await firstResponse).status(), 200);
  await page.getByText("已保存", { exact: true }).waitFor();
  assert.equal(reads, 1);
  const refresh = page.waitForResponse((r) => r.url().endsWith("/v1/auth/me"));
  releaseMode();
  assert.equal((await refresh).status(), 200);
  await mode.getByText("深色", { exact: true }).waitFor();
  await density.getByText("宽松", { exact: true }).waitFor();
  assert.equal(await mode.isEnabled(), true);
  assert.equal(await density.isEnabled(), true);
  assert.equal(reads, 2);
  console.log("✓ 外观和密度分别提交，反序返回后仅刷新一次，两项都正确");
} finally {
  await browser.close();
}
