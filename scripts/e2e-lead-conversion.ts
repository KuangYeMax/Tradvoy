import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert.equal(base.hostname, "127.0.0.1");
assert(process.env.TV_CHROME);
const browser = await chromium.launch({ executablePath: process.env.TV_CHROME, args: ["--no-sandbox"] });

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: width < 500 });
    try {
      const login = await page.request.post(new URL("/v1/auth/login", base).href, {
        data: {
          identifier: "admin.a@tradvoy.local",
          password: DEMO_PASSWORD,
        },
      });
      assert.equal(login.status(), 200);
      const { tenant } = (await login.json()) as { tenant: { id: string } };
      const headers = { "x-tenant-id": tenant.id };
      const add = async (object: string, data: Record<string, unknown>) => {
        const r = await page.request.post(new URL(`/v1/records/${object}`, base).href, { headers, data });
        assert.equal(r.status(), 201, await r.text());
        return ((await r.json()) as { data: { id: string } }).data.id;
      };
      const leadName = `浏览器转化线索 ${width}`;
      const companyName = `浏览器预填公司 ${width}`;
      const lead = await add("leads", { name: leadName, company: companyName, source: "website", phone: "010-1234 5555" });
      const task = await add("tasks", { name: `从线索改挂任务 ${width}`, status: "open", leadId: lead });
      await page.goto(new URL(`/leads/${lead}`, base).href);
      await page.getByRole("button", { name: "转化", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const deal = dialog.getByRole("checkbox", { name: "同时新建商机", exact: true });
      assert.equal(await deal.isChecked(), false);
      await deal.check();
      await dialog.getByRole("spinbutton", { name: "金额", exact: true }).fill("12.30");
      if (width === 390) {
        await page.route(
          (u) => u.pathname === `/v1/records/leads/${lead}/convert`,
          (route) => route.fulfill({ status: 503, json: { error: { code: "INTERNAL", message: "隔离测试：请再次确认" } } }),
          { times: 1 },
        );
        await dialog.getByRole("button", { name: "转化", exact: true }).click();
        await dialog.getByRole("alert").getByText("隔离测试：请再次确认").waitFor();
        assert.equal(await dialog.getByRole("spinbutton", { name: "金额", exact: true }).inputValue(), "12.30");
      }
      const applied = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/v1/records/leads/${lead}/convert`);
      await dialog.getByRole("button", { name: "转化", exact: true }).click();
      const result = await applied;
      assert.equal(result.status(), 200, await result.text());
      const { data } = (await result.json()) as { data: { companyId: string; contactId: string; opportunityId: string } };
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("region", { name: "转化去向" }).locator(`a[href="/companies/${data.companyId}"]`).waitFor();
      assert.equal(await page.getByRole("button", { name: "转化", exact: true }).count(), 0);
      assert.equal(await page.locator(`a[href="/contacts/${data.contactId}"]`).count(), 1);
      assert.equal(await page.getByRole("heading", { level: 1 }).locator("[data-edit-trigger]").count(), 0);
      await page.getByText("已完成线索转化", { exact: true }).waitFor();
      await page.goto(new URL("/leads?view=kanban&q=" + encodeURIComponent(leadName), base).href);
      const locked = page.getByRole("region", { name: "已转化", exact: true }).locator(`a[href="/leads/${lead}"]`);
      await locked.waitFor();
      assert.equal(await locked.locator('xpath=ancestor::*[@data-slot="card"][1]').getAttribute("draggable"), "false");
      const oldTask = await page.request.get(new URL(`/v1/records/tasks/${task}`, base).href, { headers });
      assert.equal(oldTask.status(), 200);
      const { data: changed } = (await oldTask.json()) as { data: Record<string, unknown> };
      assert.deepEqual([changed.leadId, changed.companyId, changed.opportunityId], [lead, data.companyId, data.opportunityId]);

      const reusedName = `已有公司特定查询 ${width}`;
      const reusedCompany = await add("companies", { name: reusedName, source: "website" });
      const wrongCompany = await add("companies", { name: `其他公司对照 ${width}`, source: "website" });
      const reused = await add("contacts", { companyId: reusedCompany, name: `同司联系人 ${width}`, gender: "unknown" });
      await add("contacts", { companyId: wrongCompany, name: `隔列联系人 ${width}`, gender: "unknown" });
      const second = await add("leads", { name: `第二条转换线索 ${width}`, company: `默认不强写 ${width}`, source: "website" });
      await page.goto(new URL(`/leads/${second}`, base).href);
      await page.getByRole("button", { name: "转化", exact: true }).click();
      await dialog.getByRole("button", { name: "使用已有公司", exact: true }).click();
      await dialog.getByRole("textbox", { name: "搜索公司", exact: true }).fill(reusedName);
      await dialog.getByRole("combobox", { name: "公司", exact: true }).click();
      await page.getByRole("option", { name: reusedName, exact: true }).click();
      await dialog.getByRole("button", { name: "使用已有联系人", exact: true }).click();
      await dialog.getByRole("combobox", { name: "联系人", exact: true }).click();
      assert.equal(await page.getByRole("option", { name: `隔列联系人 ${width}`, exact: true }).count(), 0);
      await page.getByRole("option", { name: `同司联系人 ${width}`, exact: true }).click();
      const appliedExisting = page.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/v1/records/leads/${second}/convert`,
      );
      await dialog.getByRole("button", { name: "转化", exact: true }).click();
      const existing = await appliedExisting;
      assert.equal(existing.status(), 200, await existing.text());
      const resultExisting = (await existing.json()).data as { companyId: string; contactId: string; opportunityId: string | null };
      assert.deepEqual([resultExisting.companyId, resultExisting.contactId, resultExisting.opportunityId], [reusedCompany, reused, null]);
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("region", { name: "转化去向" }).locator(`a[href="/companies/${reusedCompany}"]`).waitFor();
      await page.request
        .patch(new URL(`/v1/records/contacts/${reused}`, base).href, { headers, data: { email: `return-${width}@parity.example` } })
        .then((r) => assert.equal(r.status(), 200));
      const returningLead = () =>
        add("leads", {
          name: `同司联系人 ${width}`,
          company: reusedName,
          email: `return-${width}@parity.example`,
          source: "website",
        });
      const total = async (object: string) => {
        const r = await page.request.get(new URL(`/v1/records/${object}?pageSize=1`, base).href, { headers });
        assert.equal(r.status(), 200);
        return ((await r.json()) as { meta: { total: number } }).meta.total;
      };
      for (const manualNew of [false, true]) {
        const returning = await returningLead();
        const before = await Promise.all([total("companies"), total("contacts")]);
        const previewPath = `/v1/records/leads/${returning}/conversion-preview`;
        let releasePreview: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
          releasePreview = resolve;
        });
        await page.route(
          (u) => u.pathname === previewPath,
          async (route) => {
            await gate;
            await route.continue();
          },
          { times: 1 },
        );
        await page.goto(new URL(`/leads/${returning}`, base).href);
        await page.getByRole("button", { name: "转化", exact: true }).click();
        const submit = dialog.getByRole("button", { name: "转化", exact: true });
        await dialog.getByText("正在查找已有公司和联系人…", { exact: true }).waitFor();
        assert(await submit.isDisabled(), "不得在建议仍未返回时按无匹配提交");
        if (manualNew) {
          await dialog.getByRole("button", { name: "新建公司", exact: true }).click();
          await dialog.getByRole("button", { name: "新建联系人", exact: true }).click();
        }
        releasePreview();
        await dialog.getByText("正在查找已有公司和联系人…", { exact: true }).waitFor({ state: "hidden" });
        const submitted = page.waitForResponse(
          (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/v1/records/leads/${returning}/convert`,
        );
        await submit.click();
        const response = await submitted;
        assert.equal(response.status(), 200, await response.text());
        const converted = (await response.json()).data as { companyId: string; contactId: string; opportunityId: string | null };
        if (manualNew) {
          assert.notEqual(converted.companyId, reusedCompany);
          assert.notEqual(converted.contactId, reused);
        } else {
          assert.deepEqual([converted.companyId, converted.contactId, converted.opportunityId], [reusedCompany, reused, null]);
        }
        const delta = manualNew ? 1 : 0;
        assert.deepEqual(
          await Promise.all([total("companies"), total("contacts")]),
          before.map((n) => n + delta),
        );
        await dialog.waitFor({ state: "hidden" });
      }
      // Only the preview is synthetic in these UI-fallback checks; all mutations above went to PostgreSQL.
      const errorCase = await returningLead();
      await page.route(
        (u) => u.pathname === `/v1/records/leads/${errorCase}/conversion-preview`,
        (route) => route.fulfill({ status: 503, json: {} }),
        {
          times: 1,
        },
      );
      await page.goto(new URL(`/leads/${errorCase}`, base).href);
      await page.getByRole("button", { name: "转化", exact: true }).click();
      await dialog.getByText("未能取得匹配建议，请分别手动确认公司和联系人。", { exact: true }).waitFor();
      const failedSubmit = dialog.getByRole("button", { name: "转化", exact: true });
      assert(await failedSubmit.isDisabled());
      await dialog.getByRole("button", { name: "新建公司", exact: true }).click();
      assert(await failedSubmit.isDisabled());
      await dialog.getByRole("button", { name: "新建联系人", exact: true }).click();
      assert(!(await failedSubmit.isDisabled()));
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      const capped = await returningLead();
      await page.route(
        (u) => u.pathname === `/v1/records/leads/${capped}/conversion-preview`,
        (route) =>
          route.fulfill({
            json: {
              companies: [{ id: reusedCompany, name: reusedName }],
              contacts: [
                { id: reused, name: `同司联系人 ${width}`, companyId: reusedCompany },
                ...Array.from({ length: 11 }, (_, i) => ({ id: "synthetic-" + i, name: "其他公司同邮箱", companyId: wrongCompany })),
              ],
            },
          }),
        { times: 1 },
      );
      await page.goto(new URL(`/leads/${capped}`, base).href);
      await page.getByRole("button", { name: "转化", exact: true }).click();
      await dialog.getByText("匹配联系人较多，请选择已有联系人或明确新建。", { exact: true }).waitFor();
      assert(await dialog.getByRole("button", { name: "转化", exact: true }).isDisabled());
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      console.log(`✓ ${width}px：新建和复用、任务改挂、转化后只读；建议延迟、失败、截断和手选保护通过`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
