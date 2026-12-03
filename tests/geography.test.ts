import { expect, it } from "vitest";
import { as, client, j } from "./helpers.ts";

it("只给已绑定公司的账户提供指定国家省州，对标编号不随库版本静默变化", async () => {
  const path = "/v1/geography/subdivisions?country=";
  expect((await client().get(path + "CN")).status).toBe(401);
  const a = await as("a", "sales-representative");
  expect((await client(a.cookie).get(path + "CN")).status).toBe(409);
  expect((await a.get(path + "china")).status).toBe(400);
  const lookup = async (country: string) => {
    const r = await a.get(path + country);
    expect(r.status).toBe(200);
    return (await j<{ data: { name: string; code: string; zhName?: string }[] }>(r)).data;
  };
  const cn = await lookup("CN");
  expect(cn).toEqual(expect.arrayContaining([{ name: "Zhejiang", code: "CN-33", zhName: "浙江省" }]));
  expect(cn.every((item) => item.code.startsWith("CN-"))).toBe(true);
  expect(new Set(cn.map(({ code }) => code)).size).toBe(cn.length);
  expect(await lookup("US")).toEqual(expect.arrayContaining([{ code: "US-CA", name: "California" }]));
  expect(await lookup("ZZ")).toEqual([]);
});
