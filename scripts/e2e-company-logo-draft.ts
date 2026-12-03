// 以真实浏览器验证公司资料草稿，/v1 请求在浏览器内拦截，不连数据库、不改公司资料。
// 运行：在本地起 Vite，TV_BASE=http://127.0.0.1:5817 TV_CHROMIUM=/path/to/chromium node --import tsx scripts/e2e-company-logo-draft.ts。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:5817");
if (!["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("只允许本地测试服务");
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uEAAAAASUVORK5CYII=", "base64");
const companies = {
  a: {
    id: "a",
    name: "测试公司甲",
    no: 1,
    status: "active",
    defaultLocale: "zh-CN",
    timeZone: "Asia/Shanghai",
    currency: "CNY",
    address: "",
    taxId: "",
    logoAttachmentId: null,
  },
  b: {
    id: "b",
    name: "测试公司乙",
    no: 2,
    status: "active",
    defaultLocale: "zh-CN",
    timeZone: "Asia/Shanghai",
    currency: "CNY",
    address: "",
    taxId: "",
    logoAttachmentId: null,
  },
};
type TenantId = keyof typeof companies;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  const wait = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([promise, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("等待附件请求超时")), 5_000)))]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  return { promise, resolve, wait };
}
const pauses = Array.from({ length: 2 }, () => ({ arrived: deferred(), released: deferred(), sent: deferred() }));
const browser = await chromium.launch({ executablePath: process.env.TV_CHROMIUM });
try {
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(5_000);
  let current: TenantId = "a";
  let uploads = 0;
  const patches: { tenant: string | undefined; body: Record<string, unknown> }[] = [];
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const tenant = request.headers()["x-tenant-id"];
    if (path === "/v1/auth/me")
      return route.fulfill({
        json: {
          tenant: companies[current],
          user: { id: "admin", name: "测试管理员", email: "admin@example.test", appearance: {}, isPlatformAdmin: false },
          role: { key: "admin" },
          tenants: Object.values(companies).map((t) => ({ id: t.id, name: t.name, roleName: "管理员" })),
        },
      });
    if (path === "/v1/auth/switch-tenant") {
      const { tenantId } = request.postDataJSON() as { tenantId: TenantId };
      current = tenantId;
      return route.fulfill({ json: {} });
    }
    if (path === "/v1/tenant") {
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as Record<string, unknown>;
        patches.push({ tenant, body });
        Object.assign(companies[current], body);
      }
      return route.fulfill({ json: companies[current] });
    }
    if (path === "/v1/attachments" && request.method() === "POST") {
      assert.equal(tenant, "a");
      const i = uploads++;
      const gate = pauses[i]!;
      gate.arrived.resolve();
      await gate.released.promise;
      await route.fulfill({ status: 201, json: { data: { id: `fixture-logo-${i}` } } });
      gate.sent.resolve();
      return;
    }
    if (path.startsWith("/v1/attachments/")) return route.fulfill({ contentType: "image/png", body: image });
    if (path === "/v1/members") return route.fulfill({ json: { data: [], meta: { total: 0 } } });
    if (path === "/v1/invitations") return route.fulfill({ json: { data: [] } });
    throw new Error(`未预期的接口：${request.method()} ${path}`);
  });
  await page.goto(new URL("/settings/company", base).href);
  const field = (label: string) => page.getByText(label, { exact: true }).locator("..").locator("input");
  const upload = page.locator("button").filter({ hasText: /^上传$/ });
  const save = page.locator("button").filter({ hasText: /^保存$/ });
  const choose = () => page.locator("input[type=file]").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: image });

  await field("公司名称").fill("上传前草稿");
  await choose();
  await pauses[0]!.arrived.wait();
  assert.equal(await upload.isDisabled(), true);
  assert.equal(await save.isDisabled(), true);
  await field("公司名称").fill("上传期间的新名称");
  await field("税号").fill("DRAFT-123");
  pauses[0]!.released.resolve();
  await page.getByAltText("公司 Logo").waitFor();
  assert.equal(await field("公司名称").inputValue(), "上传期间的新名称");
  assert.equal(await field("税号").inputValue(), "DRAFT-123");
  await save.click();
  await page.getByText("已保存公司信息").waitFor();
  assert.equal(patches.length, 1);
  assert.equal(patches[0]!.tenant, "a");
  assert.equal(patches[0]!.body.logoAttachmentId, "fixture-logo-0");
  assert.equal(patches[0]!.body.name, "上传期间的新名称");
  assert.equal(patches[0]!.body.taxId, "DRAFT-123");

  await choose();
  await pauses[1]!.arrived.wait();
  await page.getByRole("button", { name: "切换公司" }).click();
  await page.getByRole("menuitem", { name: "测试公司乙" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.getByRole("button", { name: "切换公司" }).click();
  await page.getByRole("menuitem", { name: "公司信息" }).click();
  await field("公司名称").waitFor();
  const received = page.waitForResponse((r) => r.url().endsWith("/v1/attachments") && r.status() === 201);
  pauses[1]!.released.resolve();
  await pauses[1]!.sent.wait();
  assert.equal(await (await received).finished(), null);
  assert.equal(await field("公司名称").inputValue(), "测试公司乙");
  assert.equal(await page.getByAltText("公司 Logo").count(), 0);
  assert.equal(await save.isDisabled(), true);
  assert.equal(patches.length, 1);
  console.log("✓ Logo 迟到时保留草稿；切换到另一家公司后迟到响应不会写进新草稿");
} finally {
  pauses.forEach((p) => p.released.resolve());
  await browser.close();
}
