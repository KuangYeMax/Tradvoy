import { expect, it } from "vitest";
import { admin, as, fixtures, j, ownOnly } from "./helpers.ts";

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
  expect(await lookup("野杉")).toEqual([hit]);
  expect(await lookup("杉")).toEqual([hit]);
  expect(await lookup("野杉 39")).toEqual([hit]);
  expect(await lookup("野杉 89")).toEqual([]);
  expect(await lookup("野杉", who)).toEqual([]);
  expect(await lookup("野杉   Atlas")).toEqual([hit]);
  expect(await lookup("ATLAS DrillPartner geodemo 5550139")).toEqual([hit]);
  expect(await lookup("unit.example 地表")).toEqual([]);
  expect(await lookup("ATLAS 野杉", who)).toEqual([]);
  expect(await lookup("联络人 atlas")).toEqual([distractor]);
  expect((await owner.patch(path + "/" + hit, { company: "松木物流中心" })).status).toBe(200);
  expect(await lookup("Atlas 野杉")).toEqual([]);
  expect(await lookup("野杉")).toEqual([]);
  expect(await lookup("杉")).toEqual([]);
  expect(await lookup("松木物流 Atlas")).toEqual([hit]);
  expect((await owner.del(path + "/" + hit)).status).toBe(200);
  expect(await lookup("松木物流 Atlas")).toEqual([]);
});

it("高频短词不截断：分页和汇总一致，实际统计仍限定租户和人员", async () => {
  const owner = await as("a", "admin");
  const { who, id } = await ownOnly(owner);
  const f = await fixtures();
  await admin(async (db) => {
    await db.query(
      `INSERT INTO app.leads(tenant_id,name,company,owner_id,source,status_id,created_by)
       SELECT $1,'短词演示 '||n,'榄港工贸', CASE WHEN n<=7 THEN $2::uuid ELSE $3::uuid END, 'website',
         (SELECT id FROM app.options WHERE tenant_id=$1 AND set_key='leadStatus' LIMIT 1),$3
       FROM generate_series(1,270) n`,
      [f.tenants.a.id, id, f.tenants.a.users.admin.id],
    );
  });
  const q = encodeURIComponent("榄港");
  const read = await j<{ data: unknown[]; meta: { total: number } }>(await owner.get("/v1/records/leads?pageSize=20&q=" + q));
  expect(read.meta.total).toBe(270);
  expect(read.data).toHaveLength(20);
  const last = await j<{ data: unknown[]; meta: { total: number } }>(await owner.get("/v1/records/leads?pageSize=20&page=14&q=" + q));
  expect(last.meta.total).toBe(270);
  expect(last.data).toHaveLength(10);
  const group = await j<{ data: { value: string; count: number }[] }>(await owner.get("/v1/records/leads/groups?by=source&q=" + q));
  expect(group.data).toEqual([{ value: "website", count: 270 }]);
  const limited = await j<{ meta: { total: number } }>(await who.get("/v1/records/leads?q=" + q));
  expect(limited.meta.total).toBe(7);
});
