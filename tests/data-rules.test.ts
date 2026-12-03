// 数据规则（P-10）：默认访问只补范围不开操作、共享可开操作、限制优先级最高；条件 SQL 版和逐行判定同义；版本冲突、校验、权限检查带规则来源。
import { describe, expect, it } from "vitest";
import type { Cond } from "../shared/data-rules.ts";
import { randomUUID } from "node:crypto";
import { admin, as, j, login, type Client } from "./helpers.ts";

type Created = { data: { id: string } };
type List = { data: { id: string }[]; meta: { total: number } };
const ALL = { view: "all", create: true, edit: "all", delete: "none" };

/** 新建一个自定义角色的成员（默认只看 / 改自己负责的线索），不动共享夹具。 */
async function ownOnly(boss: Client, objects: Record<string, unknown> = {}): Promise<{ who: Client; id: string }> {
  const tag = randomUUID().slice(0, 6);
  const role = await j<{ id: string }>(
    await boss.post("/v1/roles", {
      key: `rule-${tag}`,
      name: `规则测试 ${tag}`,
      permissions: { pages: ["*"], objects: { leads: { view: "own", create: true, edit: "own", delete: "none" }, ...objects }, capabilities: [] },
    }),
  );
  const email = `rule.${tag}@example.com`;
  const m = await j<{ userId: string }>(await boss.post("/v1/members", { name: "规则测试", email, password: "Rule#20260", roleId: role.id }));
  return { who: await login(email, "Rule#20260"), id: m.userId };
}

async function seed(boss: Client, tag: string) {
  const mk = async (name: string, extra: Record<string, unknown>) =>
    (await j<Created>(await boss.post("/v1/records/leads", { name: `${tag} ${name}`, source: "website", ...extra }))).data.id;
  return {
    expo: await mk("展会", { source: "exhibition", country: "DE" }),
    web: await mk("官网", { source: "website", country: "US", email: "a@x.test" }),
    partner: await mk("伙伴", { source: "partner" }),
    partner2: await mk("伙伴二", { source: "partner", country: "DE" }),
  };
}
const ids = async (who: Client, tag: string) =>
  (await j<List>(await who.get(`/v1/records/leads?pageSize=100&q=${encodeURIComponent(tag)}`))).data.map((r) => r.id).sort();
const rule = async (boss: Client, body: Record<string, unknown>) => {
  const res = await boss.post("/v1/data-rules", {
    key: `r-${Math.random().toString(36).slice(2, 10)}`,
    name: "测试规则",
    object: "leads",
    roleIds: [],
    ...body,
  });
  expect(res.status).toBe(201);
  return j<{ id: string; version: number }>(res);
};

describe("数据规则（P-10）", () => {
  it("限制规则优先级最高：角色看全部、共享也给了，范围外照样看不到、改不了", async () => {
    const boss = await as("a", "admin");
    const tag = `限制${Date.now() % 1e6}`;
    const s = await seed(boss, tag);
    const { who, id } = await ownOnly(boss, { leads: ALL });
    expect(await ids(who, tag)).toEqual(Object.values(s).sort());
    await rule(boss, { kind: "share", userIds: [id], ops: { view: { type: "all" }, edit: { type: "all" } } });
    await rule(boss, { kind: "restrict", userIds: [id], ops: { view: { type: "filter", filter: { field: "source", op: "eq", value: "exhibition" } } } });
    expect(await ids(who, tag)).toEqual([s.expo]);
    expect((await who.get(`/v1/records/leads/${s.web}`)).status).toBe(404);
    expect((await who.patch(`/v1/records/leads/${s.web}`, { name: "越界改" })).status).toBe(404);
    expect((await who.patch(`/v1/records/leads/${s.expo}`, { name: `${tag} 展会改` })).status).toBe(200);
  });

  it("共享规则给只看自己的人开一批记录；编辑只给指定那几条", async () => {
    const boss = await as("a", "admin");
    const tag = `共享${Date.now() % 1e6}`;
    const s = await seed(boss, tag);
    const { who, id } = await ownOnly(boss);
    expect(await ids(who, tag)).toEqual([]);
    await rule(boss, {
      kind: "share",
      userIds: [id],
      ops: { view: { type: "filter", filter: { field: "source", op: "eq", value: "partner" } }, edit: { type: "ids", ids: [s.partner] } },
    });
    expect(await ids(who, tag)).toEqual([s.partner, s.partner2].sort());
    expect((await who.patch(`/v1/records/leads/${s.partner}`, { city: "宁波" })).status).toBe(200);
    expect((await who.patch(`/v1/records/leads/${s.partner2}`, { city: "宁波" })).status).toBe(403);
  });

  it("关联名称按目标对象的共享和限制规则裁剪，另一公司仍不可读", async () => {
    const boss = await as("a", "admin");
    const other = await as("b", "admin");
    const { who, id } = await ownOnly(boss, { opportunities: ALL });
    const company = await j<Created>(await boss.post("/v1/records/companies", { name: "关联公司", source: "exhibition" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", { name: "关联商机", companyId: company.data.id, source: "website", currency: "USD" }),
    );
    const page = async () =>
      await j<{ data: { companyId: string | null }; labels: { records: Record<string, string> } }>(await who.get(`/v1/records/opportunities/${opp.data.id}`));
    expect((await page()).labels.records[company.data.id]).toBeUndefined();
    expect((await page()).data.companyId).toBeNull();
    await rule(boss, { object: "companies", kind: "share", userIds: [id], ops: { view: { type: "all" } } });
    expect((await page()).labels.records[company.data.id]).toBe("关联公司");
    await rule(boss, {
      object: "companies",
      kind: "restrict",
      userIds: [id],
      ops: { view: { type: "filter", filter: { field: "source", op: "eq", value: "website" } } },
    });
    expect((await page()).labels.records[company.data.id]).toBeUndefined();
    expect((await page()).data.companyId).toBeNull();
    const filtered = async (companyId: string | null) => {
      const filter = encodeURIComponent(JSON.stringify({ companyId }));
      return await j<List>(await who.get(`/v1/records/opportunities?q=关联商机&filter=${filter}`));
    };
    expect((await filtered(null)).data.map((item) => item.id)).toContain(opp.data.id);
    expect((await filtered(company.data.id)).data).toEqual([]);
    expect((await who.post("/v1/records/opportunities", { name: "新关联", companyId: company.data.id, source: "website", currency: "USD" })).status).toBe(400);
    const timeline = await j<{ data: { changes: { companyId?: string | null } }[] }>(await who.get(`/v1/records/opportunities/${opp.data.id}/timeline`));
    expect(timeline.data.map((item) => item.changes.companyId)).toContain(null);
    expect((await other.get(`/v1/records/opportunities/${opp.data.id}`)).status).toBe(404);
  });

  it("权限检查从合成范围报告全部或受限，并保留可见的历史关联 ID", async () => {
    const boss = await as("a", "admin");
    const { who, id } = await ownOnly(boss, { companies: { view: "own", create: false, edit: "none", delete: "none" }, opportunities: ALL });
    const company = await j<Created>(await boss.post("/v1/records/companies", { name: "历史关联目标", source: "exhibition" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", { name: "历史关联主记录", companyId: company.data.id.toUpperCase(), source: "website", currency: "USD" }),
    );
    const check = async () => j(await boss.get(`/v1/roles/check?userId=${id}&object=companies&action=view`));
    const visible = async () =>
      (await j<{ data: { changes: { companyId?: string | null } }[] }>(await who.get(`/v1/records/opportunities/${opp.data.id}/timeline`))).data;
    expect(await check()).toMatchObject({ result: "scoped", scope: "own" });
    expect(await visible()).toEqual([expect.objectContaining({ changes: expect.objectContaining({ companyId: null }) })]);
    await rule(boss, { object: "companies", kind: "share", userIds: [id], ops: { view: { type: "all" } } });
    expect(await check()).toMatchObject({ result: "allow", scope: "all" });
    expect(await visible()).toEqual([expect.objectContaining({ changes: expect.objectContaining({ companyId: company.data.id }) })]);
    await rule(boss, {
      object: "companies",
      kind: "restrict",
      userIds: [id],
      ops: { view: { type: "filter", filter: { field: "source", op: "eq", value: "website" } } },
    });
    expect(await check()).toMatchObject({ result: "scoped", scope: "filter" });
    expect(await visible()).toEqual([expect.objectContaining({ changes: expect.objectContaining({ companyId: null }) })]);
  });

  it("邮箱大小写不同仍按同一公司范围正常读、改和归档", async () => {
    const boss = await as("a", "admin");
    const { who, id } = await ownOnly(boss);
    const lead = await j<Created>(await boss.post("/v1/records/leads", { name: "邮件范围", source: "website", email: "Sales@Example.test" }));
    const emailScope = { type: "filter", filter: { field: "email", op: "eq", value: "sales@example.test" } };
    await rule(boss, { kind: "share", userIds: [id], ops: { view: emailScope, edit: emailScope, delete: emailScope } });
    expect((await who.get(`/v1/records/leads/${lead.data.id}`)).status).toBe(200);
    expect((await who.patch(`/v1/records/leads/${lead.data.id}`, { name: "邮件范围更新" })).status).toBe(200);
    expect((await who.del(`/v1/records/leads/${lead.data.id}`)).status).toBe(200);
  });

  it("默认访问只给本来有这个操作的人补范围，不替没有的人打开", async () => {
    const boss = await as("a", "admin");
    const tag = `默认${Date.now() % 1e6}`;
    const s = await seed(boss, tag);
    const own = await ownOnly(boss);
    const none = await ownOnly(boss, { leads: { view: "none", create: false, edit: "none", delete: "none" } });
    const view = {
      view: {
        type: "filter",
        filter: {
          any: [
            { field: "country", op: "eq", value: "DE" },
            { field: "email", op: "notEmpty" },
          ],
        },
      },
    };
    await rule(boss, { kind: "default", userIds: [own.id, none.id], ops: view });
    expect(await ids(own.who, tag)).toEqual([s.expo, s.web, s.partner2].sort());
    expect((await none.who.get(`/v1/records/leads?q=${encodeURIComponent(tag)}`)).status).toBe(403);
  });

  it("数据库规则按照每组运算符和空值语义筛选", async () => {
    const boss = await as("a", "admin");
    const tag = `同义${Date.now() % 1e6}`;
    const seeded = await seed(boss, tag);
    await admin((c) => c.query("UPDATE app.leads SET country = '' WHERE id = $1", [seeded.partner]));
    await admin((c) => c.query("UPDATE app.leads SET email = '', city = '' WHERE id = $1", [seeded.partner]));
    await admin((c) => c.query("UPDATE app.leads SET city = 'A' WHERE id = $1", [seeded.expo]));
    const { who, id } = await ownOnly(boss);
    const conds: Cond[] = [
      { field: "source", op: "eq", value: "partner" },
      { field: "source", op: "neq", value: "partner" },
      { field: "country", op: "neq", value: "DE" },
      { field: "country", op: "in", value: ["DE", "US"] },
      { field: "country", op: "in", value: [] },
      { field: "country", op: "eq", value: "" },
      { field: "country", op: "in", value: [""] },
      { field: "country", op: "neq", value: "" },
      { field: "email", op: "empty" },
      { field: "email", op: "notEmpty" },
      {
        all: [
          { field: "source", op: "eq", value: "partner" },
          { field: "country", op: "empty" },
        ],
      },
      {
        any: [
          { field: "country", op: "eq", value: "US" },
          {
            all: [
              { field: "source", op: "neq", value: "website" },
              { field: "country", op: "notEmpty" },
            ],
          },
        ],
      },
      { field: "email", op: "eq", value: "A@X.TEST" },
      { field: "email", op: "neq", value: "A@X.TEST" },
      { field: "email", op: "in", value: ["", "A@X.TEST"] },
      { field: "email", op: "eq", value: "" },
      { field: "email", op: "neq", value: "" },
      { field: "city", op: "empty" },
      { field: "city", op: "notEmpty" },
    ];
    const { expo, web, partner, partner2 } = seeded;
    const expected = [
      [partner, partner2],
      [expo, web],
      [web, partner],
      [expo, web, partner2],
      [],
      [],
      [],
      [expo, web, partner, partner2],
      [expo, partner, partner2],
      [web],
      [partner],
      [expo, web, partner2],
      [web],
      [expo, partner, partner2],
      [web],
      [],
      [expo, web, partner, partner2],
      [web, partner, partner2],
      [expo],
    ];
    expect(conds).toHaveLength(expected.length);
    const r = await rule(boss, { kind: "share", userIds: [id], ops: { view: { type: "filter", filter: conds[0] } } });
    let version = r.version;
    for (const [i, filter] of conds.entries()) {
      const res = await boss.patch(`/v1/data-rules/${r.id}`, { version, ops: { view: { type: "filter", filter } } });
      expect(res.status).toBe(200);
      version = (await j<{ version: number }>(res)).version;
      expect({ filter, got: await ids(who, tag) }).toEqual({ filter, got: expected[i]!.sort() });
    }
  });

  it("规则列表有固定分页顺序，删除角色会清理公司内的主体绑定", async () => {
    const boss = await as("a", "admin");
    const role = await j<{ id: string }>(await boss.post("/v1/roles", { key: "rule-page-role", name: "临时角色", permissions: {} }));
    const bound = await rule(boss, { kind: "restrict", userIds: [], roleIds: [role.id], ops: { view: { type: "own" } } });
    type RulePage = { data: { id: string; roleIds: string[] }[]; meta: { total: number; page: number; pageSize: number } };
    const first = await j<RulePage>(await boss.get("/v1/data-rules?page=1&pageSize=1"));
    const second = await j<RulePage>(await boss.get("/v1/data-rules?page=2&pageSize=1"));
    expect(first).toMatchObject({ meta: { page: 1, pageSize: 1 } });
    expect(first.data).toHaveLength(1);
    expect(second.data[0]?.id).not.toBe(first.data[0]?.id);
    const before = await j<RulePage>(await boss.get("/v1/data-rules?pageSize=64"));
    expect(before.data.find((item) => item.id === bound.id)?.roleIds).toEqual([role.id]);
    expect((await boss.del(`/v1/roles/${role.id}`)).status).toBe(200);
    const after = await j<RulePage>(await boss.get("/v1/data-rules?pageSize=64"));
    expect(after.data.find((item) => item.id === bound.id)?.roleIds).toEqual([]);
    expect((await boss.del(`/v1/data-rules/${bound.id}`)).status).toBe(200);
  });

  it("保存带版本号，别人改过就 409；条件字段白名单、成员必须是本公司的；非管理员不能管规则；权限检查带规则来源", async () => {
    const boss = await as("a", "admin");
    const { who, id } = await ownOnly(boss);
    const r = await rule(boss, { kind: "restrict", userIds: [id], ops: { edit: { type: "own" } } });
    expect((await boss.patch(`/v1/data-rules/${r.id}`, { version: r.version, name: "改一次" })).status).toBe(200);
    const stale = await boss.patch(`/v1/data-rules/${r.id}`, { version: r.version, name: "旧版本再改" });
    expect(stale.status).toBe(409);
    expect((await j<{ error: { code: string } }>(stale)).error.code).toBe("RULE_VERSION_CONFLICT");
    const post = (body: Record<string, unknown>) =>
      boss.post("/v1/data-rules", {
        key: `bad-${Math.random().toString(36).slice(2, 8)}`,
        name: "坏规则",
        kind: "share",
        object: "leads",
        userIds: [id],
        roleIds: [],
        ...body,
      });
    expect((await post({ ops: { view: { type: "filter", filter: { field: "annualRevenue", op: "eq", value: "1" } } } })).status).toBe(400);
    expect((await post({ ops: { view: { type: "filter", filter: { field: "passwordHash", op: "empty" } } } })).status).toBe(400);
    expect((await post({ ops: { view: { type: "filter", filter: { field: "ownerId", op: "eq", value: "not-a-uuid" } } } })).status).toBe(400);
    expect((await post({ ops: { view: { type: "filter", filter: { field: "source", op: "in", value: [true] } } } })).status).toBe(400);
    expect((await post({ ops: {} })).status).toBe(400);
    const other = await as("b", "admin");
    const bUser = (await j<{ userId: string }>(await other.get("/v1/auth/me"))) as unknown as { user: { id: string } };
    expect((await post({ userIds: [bUser.user.id], ops: { view: { type: "all" } } })).status).toBe(400);
    const rep = await as("a", "sales-representative");
    expect((await rep.get("/v1/data-rules")).status).toBe(403);
    const check = await j<{ result: string; rules: { kind: string }[] }>(await boss.get(`/v1/roles/check?userId=${id}&object=leads&action=edit`));
    expect(check).toMatchObject({ result: "scoped", rules: [{ kind: "restrict" }] });
    const k = await j<{ key: { id: string } }>(await who.post("/v1/me/api-keys", { name: "权限检查" }));
    const byKey = `/v1/roles/check?apiKeyId=${k.key.id}&object=leads&action=edit`;
    expect(await j(await boss.get(byKey))).toMatchObject(check);
    expect((await other.get(byKey)).status).toBe(404);
    expect((await boss.get(`${byKey}&userId=${id}`)).status).toBe(400);
    expect((await who.del(`/v1/me/api-keys/${k.key.id}`)).status).toBe(200);
    expect((await boss.get(byKey)).status).toBe(404);
    expect((await boss.patch(`/v1/members/${id}`, { status: "disabled" })).status).toBe(200);
    expect((await boss.get(`/v1/roles/check?userId=${id}&object=leads&action=edit`)).status).toBe(404);
  });
});
