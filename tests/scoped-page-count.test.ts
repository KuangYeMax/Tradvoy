// 两层的数据范围不能为了分页去掉；写入、改规则、换公司后的总数必须和可见行一致。
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { as, fixtures, j, type Client } from "./helpers.ts";

type Page = { data: { id: string; name: string; city: string | null }[]; meta: { total: number } };

it("计数只在同公司、同查看人和同可见快照下复用；反向取页不改变空值排序和返回顺序", async () => {
  const tag = "scope" + randomUUID().slice(0, 8);
  const f = await fixtures();
  const a = await as("a", "admin");
  const b = await as("b", "admin");
  const aRep = await as("a", "sales-representative");
  const bRep = await as("b", "sales-representative");
  const add = async (who: Client, n: number, country: string, city: string | null) => {
    const r = await who.post("/v1/records/leads", { name: `${tag} ${n}`, source: "website", country, city });
    expect(r.status).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const ruleFor = async (who: Client, userId: string, country: string) => {
    const r = await who.post("/v1/data-rules", {
      kind: "restrict",
      key: tag,
      name: "按国家裁剪",
      object: "leads",
      userIds: [userId],
      roleIds: [],
      ops: { view: { type: "filter", filter: { field: "country", op: "eq", value: country } } },
    });
    expect(r.status).toBe(201);
    return j<{ id: string; version: number }>(r);
  };
  const page = async (who: Client, i: number, pageSize = 2, sort = "city") => {
    const r = await who.get(`/v1/records/leads?q=${tag}&sort=${sort}&page=${i}&pageSize=${pageSize}`);
    expect(r.status).toBe(200);
    return j<Page>(r);
  };
  const visible = await add(a, 1, "DE", "A");
  await add(a, 2, "DE", "B");
  await add(a, 3, "DE", "C");
  await add(a, 4, "DE", "C");
  await add(a, 5, "DE", null);
  const other = await add(a, 6, "US", "A");
  const bLead = await add(b, 7, "DE", null);
  const rule = await ruleFor(a, f.tenants.a.users["sales-representative"].id, "DE");
  await ruleFor(b, f.tenants.b.users["sales-representative"].id, "DE");

  for (const sort of ["city", "-city"]) {
    const all = await page(aRep, 1, 20, sort);
    expect(all.meta.total).toBe(5);
    for (const i of [1, 2, 3, 4]) {
      const got = await page(aRep, i, 2, sort);
      expect(got.meta.total).toBe(5);
      expect(got.data.map((x) => x.id)).toEqual(all.data.slice((i - 1) * 2, i * 2).map((x) => x.id));
    }
  }
  const custom = await j<{ data: { key: string } }>(await a.post("/v1/custom-fields", { object: "leads", name: "范围测试文本", type: "text" }));
  const value = { [custom.data.key]: "match" };
  for (const id of [visible, other]) expect((await a.patch(`/v1/records/leads/${id}`, { custom: value })).status).toBe(200);
  const select = await j<Page>(await aRep.get(`/v1/records/leads?custom=${encodeURIComponent(JSON.stringify(value))}`));
  expect(select.meta.total).toBe(1);
  expect(select.data.map((x) => x.id)).toEqual([visible]);
  for (const hidden of ["ruleEmailKey", "ruleCityPresent", "leadId"]) expect(select.data[0]).not.toHaveProperty(hidden);
  const bPage = await page(bRep, 1);
  expect(bPage.meta.total).toBe(1);
  expect(bPage.data.map((x) => x.id)).toEqual([bLead]);
  await add(a, 8, "DE", null);
  expect((await page(aRep, 3)).meta.total).toBe(6);
  expect((await a.patch(`/v1/records/leads/${other}`, { country: "DE" })).status).toBe(200);
  expect((await page(aRep, 3)).meta.total).toBe(7);
  expect((await a.del(`/v1/records/leads/${other}`)).status).toBe(200);
  expect((await page(aRep, 3)).meta.total).toBe(6);
  expect(
    (
      await a.patch(`/v1/data-rules/${rule.id}`, {
        version: rule.version,
        ops: { view: { type: "filter", filter: { field: "country", op: "eq", value: "US" } } },
      })
    ).status,
  ).toBe(200);
  expect((await page(aRep, 1)).meta.total).toBe(0);
  expect((await page(bRep, 1)).meta.total).toBe(1);
  expect((await a.del(`/v1/data-rules/${rule.id}`)).status).toBe(200);
});

it("列表化简保留限制；非全量查看角色仍能看到明确共享的记录", async () => {
  const tag = "shareperf" + randomUUID().slice(0, 8);
  const f = await fixtures();
  const admin = await as("a", "admin");
  const manager = await as("a", "sales-manager");
  const representative = await as("a", "sales-representative");
  const companyTwo = await as("b", "sales-manager");
  const create = async (country: string) => {
    const res = await admin.post("/v1/records/leads", { name: tag + country, source: "website", country });
    expect(res.status).toBe(201);
    return (await j<{ data: { id: string } }>(res)).data.id;
  };
  const visible = await create("DE");
  const excluded = await create("US");
  const userIds = [f.tenants.a.users["sales-manager"].id, f.tenants.a.users["sales-representative"].id];
  const ruleIds: string[] = [];
  for (const rule of [
    { kind: "share", ops: { view: { type: "ids", ids: [visible, excluded] } } },
    { kind: "restrict", ops: { view: { type: "filter", filter: { field: "country", op: "eq", value: "DE" } } } },
  ]) {
    const res = await admin.post("/v1/data-rules", {
      ...rule,
      key: `${tag}-${rule.kind}`,
      name: `${tag}-${rule.kind}`,
      object: "leads",
      userIds,
      roleIds: [],
    });
    expect(res.status).toBe(201);
    ruleIds.push((await j<{ id: string }>(res)).id);
  }
  for (const who of [manager, representative, companyTwo]) {
    const res = await who.get(`/v1/records/leads?q=${tag}&pageSize=20`);
    expect(res.status).toBe(200);
    const page = await j<Page>(res);
    const expected = who === companyTwo ? [] : [visible];
    expect(page.data.map((record) => record.id)).toEqual(expected);
    expect(page.meta.total).toBe(expected.length);
  }
  for (const id of ruleIds) expect((await admin.del(`/v1/data-rules/${id}`)).status).toBe(200);
});
