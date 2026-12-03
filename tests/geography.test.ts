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

it("按中英文、含音标地名与省州编号查找，空白和无命中干净结束", async () => {
  const a = await as("a", "sales-manager");
  const path = "/v1/geography/places?";
  const find = async (q: string, locale = "zh-CN") => {
    const r = await a.get(path + new URLSearchParams({ q, locale }));
    expect(r.status).toBe(200);
    return (await j<{ data: { country: string; state: string | null; label: string }[] }>(r)).data;
  };
  expect((await find("浙江省"))[0]).toMatchObject({ country: "CN", state: "CN-33" });
  expect((await find("Zhejiang", "en"))[0]).toMatchObject({ country: "CN", state: "CN-33", label: "Zhejiang, China" });
  expect((await find("CA-ON", "en"))[0]).toMatchObject({ country: "CA", state: "CA-ON" });
  expect((await find("Sao Paulo", "en"))[0]).toMatchObject({ country: "BR", state: "BR-SP" });
  expect((await find(" US ", "en"))[0]).toMatchObject({ country: "US", state: null });
  expect(await find("zz-no-fixture-place")).toEqual([]);
  expect((await find("a")).length).toBe(10);
  expect((await a.get(path + "q=%20%20")).status).toBe(400);
});
