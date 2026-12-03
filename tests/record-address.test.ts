import { expect, it } from "vitest";
import { as, j } from "./helpers.ts";

type Location = { id: string; country: string | null; state: string | null; city: string | null; address: string | null };

it.each(["leads", "companies"] as const)("%s 换国家不保留旧省州，同国、城市和门牌不误删", async (object) => {
  const boss = await as("a", "admin");
  const outside = await as("b", "admin");
  const base = "/v1/records/" + object;
  const initial = { country: "CN", state: "CN-ZJ", city: "杭州", address: "测试路 1 号" };
  const created = await boss.post(base, { name: "地址原版对照", source: "website", ...initial });
  expect(created.status).toBe(201);
  const { id } = (await j<{ data: Location }>(created)).data;
  const change = async (patch: Partial<Location>) => {
    const r = await boss.patch(base + "/" + id, patch);
    expect(r.status).toBe(200);
    return (await j<{ data: Location }>(r)).data;
  };
  expect((await outside.patch(base + "/" + id, { country: "US" })).status).toBe(404);
  expect(await change({ country: "CN" })).toMatchObject(initial);
  expect(await change({ country: "US" })).toMatchObject({ ...initial, country: "US", state: null });
  expect(await change({ country: "CA", state: "CA-ON", city: "Toronto", address: "Test 2" })).toMatchObject({
    country: "CA",
    state: "CA-ON",
    city: "Toronto",
    address: "Test 2",
  });
  expect(await change({ country: null, state: "CA-ON" })).toMatchObject({ country: null, state: null, city: "Toronto", address: "Test 2" });
  const timeline = await j<{ data: { changes: Record<string, unknown> }[] }>(await boss.get(base + "/" + id + "/timeline"));
  expect(timeline.data.some((x) => JSON.stringify(x.changes.state) === JSON.stringify(["CN-ZJ", null]))).toBe(true);
});

it("同一个批量请求只清除实际换国家的记录，已有新国家同批不误删省州", async () => {
  const who = await as("a", "admin");
  const base = "/v1/records/leads";
  const make = async (country: string, state: string) => {
    const r = await who.post(base, { name: "批量地址 " + country, source: "website", country, state, city: "保留城市" });
    expect(r.status).toBe(201);
    return (await j<{ data: Location }>(r)).data.id;
  };
  const from = await make("CN", "CN-ZJ");
  const same = await make("US", "US-CA");
  const r = await who.post(base + "/bulk", { ids: [from, same], action: "update", patch: { country: "US" } });
  expect(r.status).toBe(200);
  const read = async (id: string) => (await j<{ data: Location }>(await who.get(base + "/" + id))).data;
  expect(await read(from)).toMatchObject({ country: "US", state: null, city: "保留城市" });
  expect(await read(same)).toMatchObject({ country: "US", state: "US-CA", city: "保留城市" });
});
