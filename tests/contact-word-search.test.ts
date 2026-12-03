import { expect, it } from "vitest";
import { admin, as, fixtures, j, ownOnly } from "./helpers.ts";

it("联系人词序无关，允许跨字段组合，但看不见的公司名即使作为第二个词也不能命中", async () => {
  const owner = await as("a", "admin");
  const external = await as("b", "admin");
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const { who, id: rep } = await ownOnly(owner, { contacts: own });
  const create = async (actor: typeof owner, path: string, values: Record<string, string>) => {
    const r = await actor.post("/v1/records/" + path, { source: "website", ...values });
    expect(r.status, await r.clone().text()).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const company = await create(owner, "companies", { name: "海岬矿服", ownerId: rep });
  const privateCompany = await create(owner, "companies", { name: "霜竹矿业" });
  const externalCompany = await create(external, "companies", { name: "海岬矿服" });
  const fields = { gender: "unknown", email: "person@geo.example", phone: "+1 (202) 555-0142", linkedin: "https://linkedin.example/team/BoreFriends" };
  const publicRecord = await create(owner, "contacts", { ...fields, name: "Walter", companyId: company, ownerId: rep });
  const privateRecord = await create(owner, "contacts", { ...fields, email: "private@geo.example", name: "Walter", companyId: privateCompany, ownerId: rep });
  await create(external, "contacts", { ...fields, name: "Walter", companyId: externalCompany });
  const ids = async (reader: typeof owner, q: string) => {
    const r = await reader.get("/v1/records/contacts?" + new URLSearchParams({ q }));
    expect(r.status, await r.clone().text()).toBe(200);
    return (await j<{ data: { id: string }[] }>(r)).data.map((x) => x.id);
  };
  expect(await ids(who, "geo.example，海岬")).toEqual([publicRecord]);
  expect(await ids(who, "海岬")).toEqual([publicRecord]);
  expect(await ids(who, "岬 42")).toEqual([publicRecord]);
  expect(await ids(who, "海岬 99")).toEqual([]);
  expect(await ids(who, "霜竹")).toEqual([]);
  expect(await ids(owner, "霜竹")).toEqual([privateRecord]);
  expect(await ids(who, "海岬矿服 5550142 BoreFriends")).toEqual([publicRecord]);
  expect(await ids(who, "BOREFRIENDS 5550142 海岬矿服")).toEqual([publicRecord]);
  expect(await ids(who, "Walter 霜竹")).toEqual([]);
  expect(await ids(who, "霜竹矿业 Walter")).toEqual([]);
  expect(await ids(owner, "霜竹 Walter")).toEqual([privateRecord]);
  expect(await ids(who, "Walter 并非海岬")).toEqual([]);
  const p = await owner.patch("/v1/records/contacts/" + publicRecord, { linkedin: "https://linkedin.example/team/NewMember" });
  expect(p.status).toBe(200);
  expect(await ids(who, "海岬 NewMember")).toEqual([publicRecord]);
  expect(await ids(who, "海岬 BoreFriends")).toEqual([]);
  const group = await who.get("/v1/records/contacts/groups?" + new URLSearchParams({ by: "companyId", q: "Walter 霜竹" }));
  expect(group.status).toBe(200);
  expect((await j<{ data: unknown[] }>(group)).data).toEqual([]);
});

it("热门公司短词不截断联系人搜索；联系人与关联公司权限分别验证", async () => {
  const owner = await as("a", "admin");
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const { who, id } = await ownOnly(owner, { contacts: own });
  const f = await fixtures();
  const c = await owner.post("/v1/records/companies", { name: "石径公司", ownerId: id, source: "website" });
  expect(c.status).toBe(201);
  const company = (await j<{ data: { id: string } }>(c)).data.id;
  await admin(async (db) => {
    await db.query(
      `INSERT INTO app.contacts(tenant_id,name,company_id,owner_id,created_by,gender)
       SELECT $1,'演示联系人 '||n,$2,CASE WHEN n<=7 THEN $3::uuid ELSE $4::uuid END,$4,'unknown' FROM generate_series(1,270) n`,
      [f.tenants.a.id, company, id, f.tenants.a.users.admin.id],
    );
  });
  const url = "/v1/records/contacts?" + new URLSearchParams({ q: "石径", pageSize: "20" });
  const load = async (actor: typeof who, path: string) => {
    const r = await actor.get(path);
    expect(r.status, await r.clone().text()).toBe(200);
    return j<{ data: unknown[]; meta: { total: number } }>(r);
  };
  const peer = await as("a", "sales-manager");
  const external = await as("b", "admin");
  const repeated = await Promise.all([load(owner, url), load(peer, url), load(external, url), load(owner, url + "&scope=mine")]);
  expect(repeated.map((r) => r.meta.total)).toEqual([270, 270, 0, 263]);
  expect((await load(owner, url + "&page=14")).data).toHaveLength(10);
  expect((await load(who, url)).meta.total).toBe(7);
  const group = await owner.get("/v1/records/contacts/groups?" + new URLSearchParams({ q: "石径", by: "companyId" }));
  expect(group.status, await group.clone().text()).toBe(200);
  expect((await j<{ data: { value: string; count: number }[] }>(group)).data).toEqual([{ value: company, count: 270 }]);
  const { who: hidden } = await ownOnly(owner, { contacts: { ...own, view: "all" } });
  expect((await hidden.get("/v1/records/companies/" + company)).status).toBe(404);
  expect((await load(hidden, "/v1/records/contacts")).meta.total).toBeGreaterThanOrEqual(270);
  expect((await load(hidden, url)).meta.total).toBe(0);

  const mixed = new URLSearchParams({ q: "石径 17", pageSize: "2", page: "6" });
  const reversed = new URLSearchParams(mixed);
  reversed.set("q", "17 石径");
  const mixedResult = await load(owner, "/v1/records/contacts?" + mixed);
  expect(mixedResult.meta.total).toBe(13);
  expect(mixedResult.data).toHaveLength(2);
  expect(await load(owner, "/v1/records/contacts?" + reversed)).toEqual(mixedResult);
  const sparse = new URLSearchParams({ q: "演示联系人 217" });
  const sparsePath = "/v1/records/contacts?" + sparse;
  expect((await load(peer, sparsePath)).meta.total).toBe(1);
  expect((await load(who, sparsePath)).meta.total).toBe(0);
  const companyMatch = new URLSearchParams({ q: "石径 217" });
  const companyPath = "/v1/records/contacts?" + companyMatch;
  expect((await load(peer, companyPath)).meta.total).toBe(1);
  expect((await load(hidden, companyPath)).meta.total).toBe(0);
  expect((await owner.patch("/v1/records/companies/" + company, { name: "岩巷公司" })).status).toBe(200);
  expect((await load(owner, url)).meta.total).toBe(0);
  expect((await load(peer, url)).meta.total).toBe(0);
  expect((await load(peer, companyPath)).meta.total).toBe(0);
  expect((await load(peer, url.replace(encodeURIComponent("石径"), encodeURIComponent("岩巷")))).meta.total).toBe(270);
});
