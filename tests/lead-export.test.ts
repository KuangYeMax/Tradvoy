import { expect, it } from "vitest";
import { csvCell, csvDownload } from "../server/modules/records/csv.ts";
import { admin, as, fixtures, j } from "./helpers.ts";

const route = "/v1/records/leads/export";

it("导出沿用筛选和租户范围；只输出允许的标准业务列，跨批不重不漏", async () => {
  const boss = await as("a", "admin");
  const manager = await as("a", "sales-manager");
  const rep = await as("a", "sales-representative");
  const other = await as("b", "admin");
  const f = await fixtures();
  const a = f.tenants.a;
  const b = f.tenants.b;
  await admin(async (db) => {
    await db.query(
      `insert into app.leads(tenant_id,name,source,status_id,owner_id,created_by,custom,deleted_at,message)
       select $1,'导出样本 '||i,'website',o.id, case when i = 1 then $2::uuid else $3::uuid end,$3,
         case when i = 1 then '{"cf_marker":"仅筛选","cf_hidden":"导出不能带出"}'::jsonb else '{}'::jsonb end,
         case when i = 206 then now() else null end,
         case when i = 1 then '中文,"引号"'||chr(10)||'续行' else null end
       from app.options o cross join generate_series(1,206) i where o.tenant_id=$1 and o.set_key='leadStatus' and o.key='new'`,
      [a.id, a.users["sales-manager"].id, a.users.admin.id],
    );
    await db.query(
      `insert into app.leads(tenant_id,name,source,status_id,owner_id,created_by)
       select tenant_id,'导出样本 别家公司','website',id,$2,$2 from app.options where tenant_id=$1 and set_key='leadStatus' and key='new'`,
      [b.id, b.users.admin.id],
    );
  });
  const query = "?q=" + encodeURIComponent("导出样本") + "&filter=" + encodeURIComponent(JSON.stringify({ source: "website" }));
  expect((await rep.get(route + query)).status).toBe(403);
  expect((await boss.get(route + "?filter=" + encodeURIComponent(JSON.stringify({ alien: 4 })))).status).toBe(400);
  const made = await boss.post("/v1/records/leads", { name: "导出样本 未命中来源", source: "exhibition" });
  expect(made.status).toBe(201);
  const response = await boss.get(route + query);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toMatch(/^text\/csv/);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-disposition")).toContain("leads.csv");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(Number(response.headers.get("content-length"))).toBe(bytes.length);
  expect(bytes.subarray(0, 3).toString("hex")).toBe("efbbbf");
  const csv = bytes.toString("utf8");
  const head = csv.split("\r\n")[0];
  expect(head).toContain('"message"');
  for (const key of ["tenantId", "ownerId", "createdBy", "custom", "deletedAt"]) expect(head).not.toContain('"' + key + '"');
  for (const mark of ["导出样本 别家公司", "导出样本 206", "导出样本 未命中来源", "导出不能带出"]) expect(csv).not.toContain(mark);
  expect(csv).toContain('"中文,""引号""\n续行"');
  const names = [...csv.matchAll(/"(导出样本 \d+)",/g)].map((m) => m[1]);
  expect(names).toHaveLength(205);
  expect(new Set(names).size).toBe(205);
  const mine = await (await manager.get(route + query + "&scope=mine")).text();
  expect([...mine.matchAll(/"(导出样本 \d+)",/g)].map((m) => m[1])).toEqual(["导出样本 1"]);
  const custom = await (await boss.get(route + query + "&custom=" + encodeURIComponent(JSON.stringify({ cf_marker: "仅筛选" })))).text();
  expect([...custom.matchAll(/"(导出样本 \d+)",/g)].map((m) => m[1])).toEqual(["导出样本 1"]);
  const outside = await (await other.get(route + query)).text();
  expect(outside).toContain("导出样本 别家公司");
  expect(outside).not.toContain("导出样本 1");
  const cancelled = await boss.get(route + query);
  await cancelled.body?.cancel();
  expect((await j<{ error: { code: string } }>(await rep.get(route))).error.code).toBe("FORBIDDEN");
});

it("CSV 单元格保留中文、标点、引号和文本边界，保守保护潜在公式开头", () => {
  expect(csvCell('甲,"乙"\n丙')).toBe('"甲,""乙""\n丙"');
  expect(csvCell("  =1")).toBe('"\'  =1"');
  expect(csvCell("+86123")).toBe('"\'+86123"');
  expect(csvCell(-123)).toBe('"-123"');
  expect(csvCell(null)).toBe('""');
});

it("并发限额在生成失败和取消时归还，不让临时下载持续占槽", async () => {
  const signal = new AbortController().signal;
  let release = () => {};
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const outstanding = Array.from({ length: 4 }, () =>
    csvDownload(signal, async () => {
      await barrier;
      throw new Error("测试生成失败");
    }),
  );
  const settled = Promise.allSettled(outstanding);
  try {
    await expect(csvDownload(signal, async () => {})).rejects.toMatchObject({ code: "RATE_LIMITED" });
  } finally {
    release();
    await settled;
  }
  const ok = await csvDownload(signal, (append) => append("验证归还\r\n"));
  expect(await ok.text()).toBe("验证归还\r\n");
});
