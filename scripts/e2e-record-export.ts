import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1", "只测隔离本地服务");
const executablePath = process.env.TV_CHROME;
assert(executablePath);
const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const dir = await mkdtemp(join(tmpdir(), "tv-export-browser-"));
const login = async (page: Awaited<ReturnType<typeof browser.newPage>>, user: string) => {
  const res = await page.request.post(new URL("/v1/auth/login", base).href, {
    data: { identifier: user + "@tradvoy.local", password: DEMO_PASSWORD },
  });
  assert.equal(res.status(), 200);
  const { tenant } = (await res.json()) as { tenant: { id: string } };
  return { "x-tenant-id": tenant.id };
};
try {
  for (const object of ["leads", "companies", "contacts", "opportunities"] as const) {
    for (const width of [1440, 390]) {
      const manager = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, acceptDownloads: true });
      const rep = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
      try {
        const headers = await login(manager, "manager.a");
        await login(rep, "representative.a");
        const marker = `CSV界面 ${object} ${width}`;
        let relationFields = {};
        if (object === "contacts" || object === "opportunities") {
          const company = await manager.request.post(new URL("/v1/records/companies", base).href, {
            headers,
            data: { name: marker + " 关联公司", source: "website" },
          });
          assert.equal(company.status(), 201, await company.text());
          relationFields = {
            companyId: (await company.json()).data.id,
            ...(object === "contacts" ? { gender: "unknown" } : { currency: "USD", amount: 42.25 }),
          };
        }
        for (const [name, source] of [
          [marker + " 命中", "website"],
          [marker + " 未命中来源", "exhibition"],
          ["不相干的线索 " + width, "website"],
        ]) {
          const r = await manager.request.post(new URL(`/v1/records/${object}`, base).href, { headers, data: { name, source, ...relationFields } });
          assert.equal(r.status(), 201, await r.text());
        }
        const search = new URLSearchParams({ q: marker, scope: "mine", view: "list", f: JSON.stringify({ source: ["website"] }) });
        const address = new URL(`/${object}?` + search, base).href;
        await manager.goto(address);
        await manager
          .getByRole("row")
          .filter({ hasText: marker + " 命中" })
          .waitFor();
        const reply = manager.waitForResponse((r) => new URL(r.url()).pathname === `/v1/records/${object}/export`);
        const download = manager.waitForEvent("download");
        await manager.getByRole("button", { name: "导出 CSV", exact: true }).click();
        const res = await reply;
        assert.equal(res.status(), 200);
        const sent = new URL(res.url()).searchParams;
        assert.equal(sent.get("q"), marker);
        assert.equal(sent.get("scope"), "mine");
        assert.deepEqual(JSON.parse(sent.get("filter")!), { source: ["website"] });
        assert.equal(sent.has("page"), false);
        assert.equal(res.request().headers()["x-tenant-id"], headers["x-tenant-id"]);
        const file = await download;
        assert.equal(file.suggestedFilename(), `${object}.csv`);
        const path = join(dir, `${object}-${width}.csv`);
        await file.saveAs(path);
        const csv = await readFile(path, "utf8");
        assert(csv.startsWith("\uFEFF"));
        assert(csv.includes(marker + " 命中"));
        if (object === "opportunities") assert(csv.includes('"42.25","USD"'));
        assert(!csv.includes("未命中来源") && !csv.includes("不相干的线索"));
        await rep.goto(address);
        await rep.getByRole("heading", { name: { leads: /线索/, companies: /公司/, contacts: /联系人/, opportunities: /商机/ }[object] }).waitFor();
        await rep.getByRole("button", { name: "筛选", exact: true }).waitFor();
        assert.equal(await rep.getByRole("button", { name: "导出 CSV", exact: true }).count(), 0);
        console.log(`✓ ${object} ${width}px：筛选与本人范围传给真实 API，实际下载 CSV，无权限不显示入口`);
      } finally {
        await manager.close();
        await rep.close();
      }
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
  await browser.close();
}
