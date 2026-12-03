import { expect, it } from "vitest";
import { as, j, ownOnly } from "./helpers.ts";

it("线索名、公司、邮箱、电话、官网、LinkedIn 均可匹配，词序不影响，短词不被忽略", async () => {
  const owner = await as("a", "admin");
  const other = await as("b", "admin");
  const { who } = await ownOnly(owner);
  const path = "/v1/records/leads";
  const create = async (actor: typeof owner, fields: Record<string, string>) => {
    const r = await actor.post(path, { source: "website", ...fields });
    expect(r.status, await r.clone().text()).toBe(201);
    return (await j<{ data: { id: string } }>(r)).data.id;
  };
  const input = {
    name: "井下工单 Atlas",
    company: "野杉勘探",
    email: "atlas@unit.example",
    website: "https://geodemo.example",
    phone: "+1 (202) 555-0139",
    linkedin: "https://linkedin.example/company/DrillPartner",
  };
  const hit = await create(owner, input);
  const distractor = await create(owner, { name: "Atlas 联络人", company: "无关公司", website: "https://unused.example" });
  await create(other, input);
  const lookup = async (q: string, actor = owner) => {
    const r = await actor.get(path + "?" + new URLSearchParams({ q }));
    expect(r.status, await r.clone().text()).toBe(200);
    return (await j<{ data: { id: string }[] }>(r)).data.map((x) => x.id);
  };
  expect(await lookup("atlas，野杉")).toEqual([hit]);
  expect(await lookup("野杉   Atlas")).toEqual([hit]);
  expect(await lookup("ATLAS DrillPartner geodemo 5550139")).toEqual([hit]);
  expect(await lookup("unit.example 地表")).toEqual([]);
  expect(await lookup("ATLAS 野杉", who)).toEqual([]);
  expect(await lookup("联络人 atlas")).toEqual([distractor]);
  expect((await owner.patch(path + "/" + hit, { company: "松木物流中心" })).status).toBe(200);
  expect(await lookup("Atlas 野杉")).toEqual([]);
  expect(await lookup("松木物流 Atlas")).toEqual([hit]);
  expect((await owner.del(path + "/" + hit)).status).toBe(200);
  expect(await lookup("松木物流 Atlas")).toEqual([]);
});
