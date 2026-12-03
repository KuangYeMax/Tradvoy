import { expect, it } from "vitest";
import { admin, as, j, ownOnly } from "./helpers.ts";

it.each(["leads", "contacts"] as const)("%s 邮箱和旧电话可搜，保持软删及同公司范围", async (object) => {
  const owner = await as("a", "admin");
  const outside = await as("b", "admin");
  const makeCompany = async (who: typeof owner) => {
    const res = await who.post("/v1/records/companies", { name: "搜索验证公司", source: "website" });
    return (await j<{ data: { id: string } }>(res)).data.id;
  };
  const aCompany = await makeCompany(owner);
  const bCompany = await makeCompany(outside);
  const base = "/v1/records/" + object;
  const make = async (who: typeof owner, name: string, companyId: string) => {
    const response = await who.post(base, {
      name,
      source: "website",
      email: "Unique.Address@Example.com",
      phone: "010-55501234",
      ...(object === "contacts" && { companyId, gender: "unknown" }),
    });
    expect(response.status).toBe(201);
    return (await j<{ data: { id: string } }>(response)).data.id;
  };
  const hit = await make(owner, "原版电话搜索记录", aCompany);
  const deleted = await make(owner, "删除后不应匹配", aCompany);
  await make(outside, "异公司不可读", bCompany);
  await owner.del(base + "/" + deleted);
  // 用隔离数据还原旧版本的格式，不触历史生产数据。
  await admin((db) => db.query(`update app.${object} set phone = $1 where id = $2`, ["+86 (10) 5550 1234", hit]));
  const search = async (value: string, extra = "", who = owner) => {
    const r = await who.get(base + "?q=" + encodeURIComponent(value) + extra);
    expect(r.status).toBe(200);
    return (await j<{ data: { id: string }[] }>(r)).data.map((x) => x.id);
  };
  expect(await search("unique.address@EXAMPLE.COM")).toEqual([hit]);
  expect(await search("@example.com", object === "contacts" ? "&sort=companyId" : "&sort=source")).toEqual([hit]);
  const groups = await owner.get(base + "/groups?by=" + (object === "contacts" ? "companyId" : "source") + "&q=%40example.com");
  expect(groups.status).toBe(200);
  expect((await j<{ data: { value: string; count: number }[] }>(groups)).data).toEqual([{ value: object === "contacts" ? aCompany : "website", count: 1 }]);
  expect(await search("@example.com")).toEqual([hit]);
  expect(await search("+86 10 5550 1234")).toEqual([hit]);
  expect(await search("010-5550 1234")).toEqual([hit]);
  expect(await search("原版电话搜索")).toEqual([hit]);
  expect(await search("010-5550 1299")).toEqual([]);
  expect(await search("5550-1234")).toEqual([hit]);
  expect(await search("unique_@example.com")).toEqual([]);
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const { who } = await ownOnly(owner, { contacts: own });
  expect(await search("@example.com", "", who)).toEqual([]);
  expect(await search("5550-1234", "", who)).toEqual([]);
  const update = await owner.patch(base + "/" + hit, { email: "updated@testing.example", phone: "010-99887766" });
  expect(update.status).toBe(200);
  expect(await search("unique.address@EXAMPLE.COM")).toEqual([]);
  expect(await search("5550-1234")).toEqual([]);
  expect(await search("updated@testing.example")).toEqual([hit]);
  expect(await search("9988-7766")).toEqual([hit]);
  expect(await search("@example.com", "&filter=" + encodeURIComponent(JSON.stringify({ source: "exhibition" })))).toEqual([]);
});
