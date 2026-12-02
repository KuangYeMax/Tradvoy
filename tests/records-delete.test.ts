// 批量操作走集合式查询（往返次数和条数无关、整批回滚），删除照各对象规则（L-12 / C-15 / K-05 / O-14 / AP-12）。
import { Kysely, PostgresDialect } from "kysely";
import { describe, expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { admin, as, fixtures, j, pool, type Client } from "./helpers.ts";

type Created = { data: { id: string; statusId: string } };
let queries = 0;
const counted = buildApp(new Kysely<DB>({ dialect: new PostgresDialect({ pool }), log: (e) => void (e.level === "query" && queries++) }));
const countedPost = (who: Client, path: string, body: unknown) =>
  counted.request(path, { method: "POST", headers: { cookie: who.cookie, "content-type": "application/json" }, body: JSON.stringify(body) });

async function leads(who: Client, n: number, tag: string): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push((await j<Created>(await who.post("/v1/records/leads", { name: `${tag} ${i}`, source: "exhibition" }))).data.id);
  return ids;
}

describe("批量操作：集合式查询", () => {
  it("改 3 条和改 30 条的 SQL 次数相同；删除也一样", async () => {
    const boss = await as("a", "admin");
    const few = await leads(boss, 3, "批量少");
    const many = await leads(boss, 30, "批量多");
    const patch = { city: "宁波" };
    const run = async (ids: string[], action: "update" | "delete") => {
      queries = 0;
      const res = await countedPost(boss, "/v1/records/leads/bulk", { ids, action, ...(action === "update" ? { patch } : {}) });
      expect(res.status).toBe(200);
      return queries;
    };
    expect(await run(many, "update")).toBe(await run(few, "update"));
    expect(await run(many, "delete")).toBe(await run(few, "delete"));
  });

  it("整批里有一条没权限：全部不改", async () => {
    const boss = await as("a", "admin");
    const rep = await as("a", "sales-representative");
    const mine = await leads(rep, 2, "销售自己的");
    const [others] = await leads(boss, 1, "老板的");
    const res = await rep.post("/v1/records/leads/bulk", { ids: [...mine, others], action: "update", patch: { city: "整批回滚" } });
    expect([403, 404]).toContain(res.status);
    for (const id of mine) expect((await j<{ data: { city: string | null } }>(await rep.get(`/v1/records/leads/${id}`))).data.city).toBeNull();
  });
});

describe("删除规则", () => {
  it("线索（L-12）：已转化不能删；只挂它的任务一起删，同时挂公司的任务保留并解除关联", async () => {
    const boss = await as("a", "admin");
    const [converted, plain] = await leads(boss, 2, "删除规则线索");
    await admin((c) => c.query("UPDATE app.leads SET converted_at = now() WHERE id = $1", [converted]));
    const blocked = await boss.del(`/v1/records/leads/${converted}`);
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe("RECORD_DELETE_BLOCKED");

    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "任务公司", source: "website" }));
    const only = await j<Created>(await boss.post("/v1/records/tasks", { name: "只挂线索", status: "open", leadId: plain }));
    const both = await j<Created>(await boss.post("/v1/records/tasks", { name: "也挂公司", status: "open", leadId: plain, companyId: co.data.id }));
    expect((await boss.del(`/v1/records/leads/${plain}`)).status).toBe(200);
    expect((await boss.get(`/v1/records/tasks/${only.data.id}`)).status).toBe(404);
    const kept = await j<{ data: { leadId: string | null; companyId: string } }>(await boss.get(`/v1/records/tasks/${both.data.id}`));
    expect(kept.data).toMatchObject({ leadId: null, companyId: co.data.id });
  });

  it("商机（O-14）有审批不能删；公司（C-15）下还有商机 / 联系人不能删", async () => {
    const boss = await as("a", "admin");
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "有商机的公司", source: "website" }));
    const opp = await j<Created>(await boss.post("/v1/records/opportunities", { name: "有审批", companyId: co.data.id, source: "website" }));
    const me = (await fixtures()).tenants.a.users.admin.id;
    await admin((c) =>
      c.query(
        "INSERT INTO app.approvals (tenant_id, name, opportunity_id, topic, owner_id, created_by) SELECT tenant_id, '折扣', id, 'discount', $2, $2 FROM app.opportunities WHERE id = $1",
        [opp.data.id, me],
      ),
    );
    expect((await boss.del(`/v1/records/opportunities/${opp.data.id}`)).status).toBe(409);
    expect((await boss.del(`/v1/records/companies/${co.data.id}`)).status).toBe(409);
    // 批量里混一条不能删的：整批不动
    const free = await j<Created>(await boss.post("/v1/records/opportunities", { name: "没审批", companyId: co.data.id, source: "website" }));
    expect((await boss.post("/v1/records/opportunities/bulk", { ids: [free.data.id, opp.data.id], action: "delete" })).status).toBe(409);
    expect((await boss.get(`/v1/records/opportunities/${free.data.id}`)).status).toBe(200);
  });

  it("联系人（K-05）：从商机联系人名单移除并在商机留痕，清掉线索上的转化去向", async () => {
    const boss = await as("a", "admin");
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "联系人公司", source: "website" }));
    const ct = await j<Created>(await boss.post("/v1/records/contacts", { name: "要删的联系人", companyId: co.data.id, gender: "unknown" }));
    const opp = await j<Created>(await boss.post("/v1/records/opportunities", { name: "联系人商机", companyId: co.data.id, source: "website" }));
    const [lead] = await leads(boss, 1, "转化去向");
    await admin(async (c) => {
      await c.query(
        "INSERT INTO app.opportunity_contacts (tenant_id, opportunity_id, contact_id) SELECT tenant_id, id, $2 FROM app.opportunities WHERE id = $1",
        [opp.data.id, ct.data.id],
      );
      await c.query("UPDATE app.leads SET converted_contact_id = $2 WHERE id = $1", [lead, ct.data.id]);
    });
    expect((await boss.del(`/v1/records/contacts/${ct.data.id}`)).status).toBe(200);
    const left = await admin((c) =>
      c.query<{ links: string; conv: string | null }>(
        "SELECT (SELECT count(*) FROM app.opportunity_contacts WHERE contact_id = $1) AS links, (SELECT converted_contact_id FROM app.leads WHERE id = $2) AS conv",
        [ct.data.id, lead],
      ),
    );
    expect({ links: Number(left.rows[0]!.links), conv: left.rows[0]!.conv }).toEqual({ links: 0, conv: null });
    const tl = await j<{ data: { action: string }[] }>(await boss.get(`/v1/records/opportunities/${opp.data.id}/timeline`));
    expect(tl.data.map((e) => e.action)).toContain("opportunity.contactRemoved");
  });
});
