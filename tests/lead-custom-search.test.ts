// 自定义字段候选只是加速：正式接口与旧 JSONB 条件保持一致，更新与归档立即生效。
import { describe, expect, it } from "vitest";
import { admin, as, fixtures, j } from "./helpers.ts";

describe("线索自定义字段筛选", () => {
  it("数字、字面值、JSON null 和复杂值维持原匹配语义，修改与归档当场生效", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const { tenants } = await fixtures();
    const qty = await j<{ data: { key: string } }>(await a.post("/v1/custom-fields", { object: "leads", name: "筛选采购量", type: "number" }));
    const key = qty.data.key;
    const add = async (client: typeof a, name: string) => {
      const r = await client.post("/v1/records/leads", { name, source: "ai" });
      expect(r.status).toBe(201);
      return (await j<{ data: { id: string } }>(r)).data.id;
    };
    const a1 = await add(a, "筛选验收甲");
    const a2 = await add(a, "筛选验收乙");
    const b1 = await add(b, "筛选验收丙");
    const base = { note: "验收钻具", sample: true, emptyChoice: null, markets: ["EU", "US"], nested: { flag: "yes", extra: "x" } };
    await admin(async (c) => {
      for (const [id, tenant, value] of [
        [a1, tenants.a.id, 7],
        [a2, tenants.a.id, 8],
        [b1, tenants.b.id, 7],
      ] as const) {
        await c.query("UPDATE app.leads SET custom = $1::jsonb || jsonb_build_object($2::text, $3::numeric(8,2)) WHERE tenant_id=$4 AND id=$5", [
          JSON.stringify(base),
          key,
          value,
          tenant,
          id,
        ]);
      }
    });

    const find = async (fields: Record<string, unknown>) => {
      const r = await a.get(`/v1/records/leads?sort=name&custom=${encodeURIComponent(JSON.stringify(fields))}`);
      expect(r.status).toBe(200);
      return j<{ data: { id: string }[]; meta: { total: number } }>(r);
    };
    for (const term of [
      { [key]: 7 },
      { [key]: "7" },
      { note: base.note },
      { sample: true },
      { emptyChoice: null },
      { notStored: null },
      { markets: ["EU"] },
      { nested: { flag: "yes" } },
      { [key]: 7, sample: true },
    ]) {
      const expected = await admin(async (c) =>
        (
          await c.query<{ id: string }>("SELECT id FROM app.leads WHERE tenant_id=$1 AND deleted_at IS NULL AND custom @> $2::jsonb ORDER BY name,id", [
            tenants.a.id,
            JSON.stringify(term),
          ])
        ).rows.map((row) => row.id),
      );
      const result = await find(term);
      expect(result.meta.total).toBe(expected.length);
      expect(result.data.map((row) => row.id)).toEqual(expected);
    }

    expect((await find({ [key]: 7 })).data.map((row) => row.id)).toEqual([a1]);
    expect((await a.patch(`/v1/records/leads/${a1}`, { custom: { [key]: 9 } })).status).toBe(200);
    expect((await find({ [key]: 7 })).meta.total).toBe(0);
    expect((await find({ [key]: 9 })).data.map((row) => row.id)).toEqual([a1]);
    expect((await a.del(`/v1/records/leads/${a1}`)).status).toBe(200);
    expect((await find({ [key]: 9 })).meta.total).toBe(0);
  });
});
