import { expect, it } from "vitest";
import { as, j, ownOnly, type Client } from "./helpers.ts";

it("公司列表跨名称、网站与 LinkedIn 逐词搜索，分页与统计只包含有权可见的公司", async () => {
  const owner = await as("a", "admin");
  const external = await as("b", "admin");
  const { who, id } = await ownOnly(owner);
  const create = async (actor: Client, values: Record<string, string>) => {
    const r = await actor.post("/v1/records/companies", { source: "website", ...values });
    expect(r.status, await r.clone().text()).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const a = await create(owner, { name: "峡桐钻具", website: "https://north-tool.example", linkedin: "https://linkedin.example/boreworks", ownerId: id });
  const b = await create(owner, { name: "峡桐配件", website: "https://north-tool.example", linkedin: "https://linkedin.example/boreworks" });
  const c = await create(external, { name: "峡桐外部", website: "https://north-tool.example", linkedin: "https://linkedin.example/boreworks" });
  await create(owner, { name: "条件不全", website: "https://north-tool.example", description: "峡桐 boreworks" });

  const results = async (actor: Client, q: string, page = 1, pageSize = 20) => {
    const params = new URLSearchParams({ q, page: String(page), pageSize: String(pageSize), sort: "createdAt" });
    const r = await actor.get("/v1/records/companies?" + params);
    expect(r.status, await r.clone().text()).toBe(200);
    return j<{ data: { id: string }[]; meta: { total: number } }>(r);
  };
  const filter = "峡桐，NORTH-TOOL boreworks";
  expect((await results(who, filter)).data.map((r) => r.id)).toEqual([a]);
  expect((await results(external, filter)).data.map((r) => r.id)).toEqual([c]);
  expect((await results(owner, filter, 1, 1)).meta.total).toBe(2);
  expect((await results(owner, "boreworks 峡桐 NORTH-TOOL", 2, 1)).data.map((r) => r.id)).toEqual([b]);
  expect((await results(who, "桐 no-match")).meta.total).toBe(0);
  expect((await results(who, "桐")).meta.total).toBe(1);
  expect((await results(who, `${"桐 ".repeat(8)}排除词`)).meta.total).toBe(1);
  expect((await results(who, `${"桐 ".repeat(7)}排除词`)).meta.total).toBe(0);
  expect((await results(owner, "%_")).meta.total).toBe(0);
  const g = await who.get("/v1/records/companies/groups?" + new URLSearchParams({ q: filter, by: "ownerId" }));
  expect(g.status, await g.clone().text()).toBe(200);
  expect((await j<{ data: { value: string; count: number }[] }>(g)).data).toEqual([{ value: id, count: 1 }]);

  const contact = await owner.post("/v1/records/contacts", { name: "顾例", companyId: a, gender: "unknown" });
  expect(contact.status, await contact.clone().text()).toBe(201);
  const contactSearch = await owner.get("/v1/records/contacts?" + new URLSearchParams({ q: "north-tool" }));
  expect(contactSearch.status, await contactSearch.clone().text()).toBe(200);
  expect((await j<{ meta: { total: number } }>(contactSearch)).meta.total).toBe(0);

  expect((await owner.patch("/v1/records/companies/" + a, { linkedin: "https://linkedin.example/newrig" })).status).toBe(200);
  expect((await results(who, filter)).meta.total).toBe(0);
  expect((await results(who, "桐 newrig")).meta.total).toBe(1);
  expect((await owner.del("/v1/records/companies/" + b)).status).toBe(200);
  expect((await results(owner, filter)).meta.total).toBe(0);
});
