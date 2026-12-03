// 自定义字段数据层（CF-01/02/06/09/10）+ 唯一值（DQ-07 底层）。
import { describe, expect, it } from "vitest";
import { mergeCustom, type FieldDefRow } from "../server/modules/custom-fields/values.ts";
import { as, j } from "./helpers.ts";

type Def = { data: { id: string; key: string } };

it("写记录时校验数据库已有的旧默认值", () => {
  const field: FieldDefRow = {
    key: "cf_legacy",
    name: "旧采购量",
    type: "number",
    config: {},
    required: false,
    disabled_at: null,
    default_value: 12,
    unique_value: false,
  };
  expect(mergeCustom([field], {}, undefined, true)).toEqual({ cf_legacy: 12 });
  expect(() => mergeCustom([{ ...field, default_value: "错的类型" }], {}, undefined, true)).toThrowError(
    expect.objectContaining({ code: "VALIDATION_FAILED", details: [expect.objectContaining({ path: "custom.cf_legacy" })] }),
  );
});

describe("自定义字段", () => {
  it("12 种类型都能建、写、读；类型不对给中文字段级提示", async () => {
    const boss = await as("a", "admin");
    const mk = async (name: string, type: string, config: object = {}) =>
      (await j<Def>(await boss.post("/v1/custom-fields", { object: "companies", name, type, config }))).data.key;
    const k = {
      text: await mk("HS 编码", "text"),
      longText: await mk("备注", "longText"),
      number: await mk("年采购量", "number"),
      currency: await mk("信用额度", "currency"),
      date: await mk("首单日期", "date"),
      datetime: await mk("最近拜访", "datetime"),
      boolean: await mk("已寄样", "boolean"),
      select: await mk("样品状态", "select", {
        options: [
          { key: "sent", label: "已寄出" },
          { key: "got", label: "已收到" },
        ],
      }),
      multi: await mk("目标市场", "multiSelect", {
        options: [
          { key: "eu", label: "欧洲" },
          { key: "us", label: "北美" },
        ],
      }),
      link: await mk("展会链接", "link"),
      rating: await mk("评分", "rating"),
      address: await mk("仓库地址", "address"),
    };
    const custom = {
      [k.text]: "8207.19",
      [k.longText]: "长文本",
      [k.number]: 1200,
      [k.currency]: { amount: 50000, currency: "USD" },
      [k.date]: "2026-12-01",
      [k.datetime]: "2026-12-01T10:00:00+08:00",
      [k.boolean]: true,
      [k.select]: "sent",
      [k.multi]: ["eu", "us"],
      [k.link]: { url: "https://example.com", label: "广交会" },
      [k.rating]: 4,
      [k.address]: { city: "Hamburg", country: "DE" },
    };
    const created = await j<{ data: { id: string; custom: Record<string, unknown> } }>(
      await boss.post("/v1/records/companies", { name: "带自定义字段的客户", source: "exhibition", custom }),
    );
    expect(created.data.custom).toEqual(custom);
    const bad = await boss.post("/v1/records/companies", { name: "错的", source: "exhibition", custom: { [k.rating]: 9, [k.select]: "nope" } });
    expect(bad.status).toBe(400);
    const body = await j<{ error: { details: { path: string; message: string }[] } }>(bad);
    expect(body.error.details.map((d) => d.message).join("|")).toMatch(/评分.*\|样品状态：不是可选的选项|样品状态：不是可选的选项\|评分/);
  });

  it("拒绝类型不合的默认值，修改选项不能留下失效的默认值", async () => {
    const boss = await as("a", "admin");
    const definition = (type: string, extra: Record<string, unknown>) =>
      boss.post("/v1/custom-fields", { object: "leads", name: "默认值校验", type, ...extra });
    const badNumber = await definition("number", { defaultValue: "12" });
    expect(badNumber.status).toBe(400);
    expect((await j<{ error: { details: { path: string }[] } }>(badNumber)).error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "defaultValue" })]),
    );

    const first = { key: "first", label: "首选" };
    const second = { key: "second", label: "备用" };
    expect((await definition("select", { config: { options: [first, { ...first, label: "重名编号" }] } })).status).toBe(400);
    const response = await definition("select", { config: { options: [first, second] }, defaultValue: first.key });
    expect(response.status).toBe(201);
    const field = (await j<Def>(response)).data;
    const href = `/v1/custom-fields/${field.id}`;
    const createLead = async (name: string) => {
      const r = await boss.post("/v1/records/leads", { name, source: "exhibition" });
      expect(r.status).toBe(201);
      return (await j<{ data: { custom: Record<string, unknown> } }>(r)).data.custom;
    };
    expect((await createLead("使用有效默认值"))[field.key]).toBe(first.key);

    const config = { options: [{ ...first, archived: true }, second] };
    expect((await boss.patch(href, { defaultValue: true })).status).toBe(400);
    expect((await boss.patch(href, { config })).status).toBe(400);
    expect((await createLead("校验失败不改旧默认值"))[field.key]).toBe(first.key);
    expect((await boss.patch(href, { config, defaultValue: second.key })).status).toBe(200);
    expect((await createLead("默认值随有效选项更新"))[field.key]).toBe(second.key);

    expect((await boss.patch(href, { defaultValue: null })).status).toBe(200);
    expect((await createLead("清空后不填默认值"))[field.key]).toBeUndefined();
    const bool = (await j<Def>(await definition("boolean", { defaultValue: false }))).data;
    expect((await createLead("保留布尔默认值"))[bool.key]).toBe(false);
  });

  it("按自定义字段筛选；停用后接口仍读到值但不能再录入；彻底删除要先停用", async () => {
    const boss = await as("a", "admin");
    const def = await j<Def>(await boss.post("/v1/custom-fields", { object: "leads", name: "展会", type: "text" }));
    const lead = await j<{ data: { id: string } }>(
      await boss.post("/v1/records/leads", { name: "展会来的", source: "exhibition", custom: { [def.data.key]: "广交会 2026" } }),
    );
    await boss.post("/v1/records/leads", { name: "别的", source: "exhibition", custom: { [def.data.key]: "汉诺威" } });
    const hit = await j<{ data: { id: string }[] }>(
      await boss.get(`/v1/records/leads?custom=${encodeURIComponent(JSON.stringify({ [def.data.key]: "广交会 2026" }))}`),
    );
    expect(hit.data.map((r) => r.id)).toEqual([lead.data.id]);
    expect((await j<{ error: { code: string } }>(await boss.del(`/v1/custom-fields/${def.data.id}`))).error.code).toBe("FIELD_NOT_DISABLED");
    await boss.patch(`/v1/custom-fields/${def.data.id}`, { disabled: true });
    const read = await j<{ data: { custom: Record<string, unknown> } }>(await boss.get(`/v1/records/leads/${lead.data.id}`));
    expect(read.data.custom[def.data.key]).toBe("广交会 2026");
    expect((await boss.patch(`/v1/records/leads/${lead.data.id}`, { custom: { [def.data.key]: "改" } })).status).toBe(400);
    expect((await boss.del(`/v1/custom-fields/${def.data.id}`)).status).toBe(200);
    const after = await j<{ data: { custom: Record<string, unknown> } }>(await boss.get(`/v1/records/leads/${lead.data.id}`));
    expect(after.data.custom[def.data.key]).toBeUndefined();
  });

  it("唯一字段：同公司未删除的记录不能重复；删除后可再用；必填与默认值生效", async () => {
    const boss = await as("a", "admin");
    const uniq = await j<Def>(await boss.post("/v1/custom-fields", { object: "contacts", name: "WhatsApp 号", type: "text", uniqueValue: true }));
    const req = await j<Def>(await boss.post("/v1/custom-fields", { object: "contacts", name: "等级", type: "text", required: true, defaultValue: "B" }));
    const company = await j<{ data: { id: string } }>(await boss.post("/v1/records/companies", { name: "唯一测试客户", source: "ai" }));
    const c1 = await j<{ data: { id: string; custom: Record<string, unknown> } }>(
      await boss.post("/v1/records/contacts", { name: "甲", companyId: company.data.id, gender: "male", custom: { [uniq.data.key]: "+8613800000000" } }),
    );
    expect(c1.data.custom[req.data.key]).toBe("B");
    const dup = await boss.post("/v1/records/contacts", {
      name: "乙",
      companyId: company.data.id,
      gender: "male",
      custom: { [uniq.data.key]: "+8613800000000" },
    });
    expect((await j<{ error: { code: string; message: string } }>(dup)).error).toMatchObject({ code: "CONFLICT", message: "已有相同的WhatsApp 号，请换一个" });
    await boss.del(`/v1/records/contacts/${c1.data.id}`);
    expect(
      (await boss.post("/v1/records/contacts", { name: "乙", companyId: company.data.id, gender: "male", custom: { [uniq.data.key]: "+8613800000000" } }))
        .status,
    ).toBe(201);
  });

  it("多选唯一值比较完整数组，子集不冲突，完整值重复时仍拒绝", async () => {
    const boss = await as("a", "admin");
    const {
      data: { key },
    } = await j<Def>(
      await boss.post("/v1/custom-fields", {
        object: "companies",
        name: "唯一市场组合",
        type: "multiSelect",
        uniqueValue: true,
        config: {
          options: [
            { key: "eu", label: "欧洲" },
            { key: "us", label: "北美" },
          ],
        },
      }),
    );
    const create = (name: string, values: string[]) => boss.post("/v1/records/companies", { name, source: "exhibition", custom: { [key]: values } });
    expect((await create("完整组合", ["eu", "us"])).status).toBe(201);
    const partial = await create("单个市场", ["eu"]);
    expect(partial.status).toBe(201);
    const {
      data: { id },
    } = await j<{ data: { id: string } }>(partial);
    const duplicate = await create("重复组合", ["eu", "us"]);
    expect(duplicate.status).toBe(409);
    expect(await j(duplicate)).toMatchObject({ error: { code: "CONFLICT" } });
    expect((await boss.patch(`/v1/records/companies/${id}`, { custom: { [key]: ["eu", "us"] } })).status).toBe(409);
  });

  it("不能清空已填写的必填字段，其他编辑仍可提交", async () => {
    const boss = await as("a", "admin");
    const required = await j<Def>(await boss.post("/v1/custom-fields", { object: "tasks", name: "确认事项", type: "text", required: true }));
    try {
      const key = required.data.key;
      const created = await boss.post("/v1/records/tasks", { name: "必填回归任务", status: "open", custom: { [key]: "有回访记录" } });
      expect(created.status).toBe(201);
      const {
        data: { id },
      } = await j<{ data: { id: string } }>(created);
      for (const value of [null, ""]) {
        const invalid = await boss.patch(`/v1/records/tasks/${id}`, { custom: { [key]: value } });
        expect(invalid.status).toBe(400);
        expect(await j(invalid)).toMatchObject({ error: { code: "VALIDATION_FAILED", details: [{ path: `custom.${key}` }] } });
      }
      expect((await boss.patch(`/v1/records/tasks/${id}`, { name: "正常改任务名" })).status).toBe(200);
      expect(await j(await boss.get(`/v1/records/tasks/${id}`))).toMatchObject({ data: { custom: { [key]: "有回访记录" } } });
    } finally {
      // 共用的隔离测试库还要验证其他模块建任务，不能遗留这条临时必填约束。
      expect((await boss.patch(`/v1/custom-fields/${required.data.id}`, { disabled: true })).status).toBe(200);
    }
  });

  it("每类记录最多 50 个自定义字段", async () => {
    const boss = await as("b", "admin");
    for (let i = 0; i < 50; i++) expect((await boss.post("/v1/custom-fields", { object: "tasks", name: `字段${i}`, type: "text" })).status).toBe(201);
    const over = await boss.post("/v1/custom-fields", { object: "tasks", name: "第51个", type: "text" });
    expect((await j<{ error: { code: string } }>(over)).error.code).toBe("FIELD_LIMIT_REACHED");
  });
});
