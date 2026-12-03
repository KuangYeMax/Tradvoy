import { expect, it } from "vitest";
import { as, j, ownOnly } from "./helpers.ts";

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
