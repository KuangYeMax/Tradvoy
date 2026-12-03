import { expect, it } from "vitest";
import { admin, as, fixtures, j, type Client } from "./helpers.ts";

const config = {
  options: [
    { key: "a", label: "甲" },
    { key: "b", label: "乙" },
    { key: "c", label: "丙" },
  ],
};
type RecordResult = { data: { id: string; custom: Record<string, unknown> } };
const create = (boss: Client, object: "leads" | "companies", key: string, values: string[]) =>
  boss.post(`/v1/records/${object}`, { name: "多选唯一回归", source: "ai", custom: { [key]: values } });

it("多选按集合判重；保留顺序，子集、删除后重用和修改自己都允许", async () => {
  const boss = await as("a", "admin");
  const def = await boss.post("/v1/custom-fields", { object: "leads", name: "集合判重", type: "multiSelect", uniqueValue: true, config });
  expect(def.status).toBe(201);
  const {
    data: { key },
  } = await j<{ data: { key: string } }>(def);
  const first = await create(boss, "leads", key, ["b", "a"]);
  expect(first.status).toBe(201);
  const { data } = await j<RecordResult>(first);
  expect(data.custom[key]).toEqual(["b", "a"]);
  for (const values of [
    ["a", "b"],
    ["b", "b", "a"],
  ]) {
    const conflict = await create(boss, "leads", key, values);
    expect(conflict.status).toBe(409);
    expect(await j(conflict)).toMatchObject({ error: { code: "CONFLICT" } });
  }
  const subset = await create(boss, "leads", key, ["a"]);
  expect(subset.status).toBe(201);
  const subsetId = (await j<RecordResult>(subset)).data.id;
  expect((await create(boss, "leads", key, ["a", "b", "c"])).status).toBe(201);
  expect((await create(boss, "leads", key, [])).status).toBe(201);
  expect((await create(boss, "leads", key, [])).status).toBe(409);
  expect((await boss.patch(`/v1/records/leads/${subsetId}`, { custom: { [key]: ["a", "b", "b"] } })).status).toBe(409);
  const own = await boss.patch(`/v1/records/leads/${data.id}`, { custom: { [key]: ["a", "b"] } });
  expect(own.status).toBe(200);
  expect((await j<RecordResult>(own)).data.custom[key]).toEqual(["a", "b"]);
  expect((await boss.del(`/v1/records/leads/${data.id}`)).status).toBe(200);
  expect((await create(boss, "leads", key, ["b", "a"])).status).toBe(201);
});

it("并发写同一集合只允许一条，且同字段键在另一公司或对象不冲突", async () => {
  const f = await fixtures();
  const a = await as("a", "admin");
  const b = await as("b", "admin");
  const key = "cf_multisetscope";
  await admin((c) =>
    c.query(
      `INSERT INTO app.custom_field_defs (tenant_id, object, key, name, type, config, unique_value)
       VALUES ($1, 'leads', $3, '范围', 'multiSelect', $4, true),
              ($2, 'leads', $3, '范围', 'multiSelect', $4, true),
              ($1, 'companies', $3, '范围', 'multiSelect', $4, true)`,
      [f.tenants.a.id, f.tenants.b.id, key, config],
    ),
  );
  const sameScope = await Promise.all([create(a, "leads", key, ["a", "c"]), create(a, "leads", key, ["c", "a", "a"])]);
  expect(sameScope.map((v) => v.status).sort()).toEqual([201, 409]);
  expect((await create(b, "leads", key, ["c", "a"])).status).toBe(201);
  expect((await create(a, "companies", key, ["c", "a"])).status).toBe(201);
});
