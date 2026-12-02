// 批量操作走集合式查询（往返次数和条数无关、整批回滚），删除照各对象规则（L-12 / C-15 / K-05 / O-14 / AP-12）。
import { Kysely, PostgresDialect } from "kysely";
import { describe, expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { admin, as, fixtures, j, ownOnly, pool, type Client } from "./helpers.ts";

type Created = { data: { id: string; statusId: string } };
let queries = 0;
const counted = buildApp(new Kysely<DB>({ dialect: new PostgresDialect({ pool }), log: (e) => void (e.level === "query" && queries++) }));
const countedPost = (who: Client, path: string, body: unknown) =>
  counted.request(path, { method: "POST", headers: { ...who.auth, "content-type": "application/json" }, body: JSON.stringify(body) });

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

  it("公司（C-15）：只有联系人也不能删；业务员看不到的商机也算；批量里混一条整批不动；移走后能删", async () => {
    const boss = await as("a", "admin");
    const own = { view: "own", create: true, edit: "own", delete: "own" };
    const { who: rep } = await ownOnly(boss, { companies: own, contacts: own });
    const withContact = await j<Created>(await rep.post("/v1/records/companies", { name: "只有联系人的公司", source: "website" }));
    const empty = await j<Created>(await rep.post("/v1/records/companies", { name: "空公司", source: "website" }));
    const ct = await j<Created>(await rep.post("/v1/records/contacts", { name: "挂着的联系人", companyId: withContact.data.id, gender: "unknown" }));
    const del = await rep.del(`/v1/records/companies/${withContact.data.id}`);
    expect(del.status).toBe(409);
    expect((await j<{ error: { code: string } }>(del)).error.code).toBe("RECORD_DELETE_BLOCKED");
    expect((await rep.post("/v1/records/companies/bulk", { ids: [empty.data.id, withContact.data.id], action: "delete" })).status).toBe(409);
    expect((await rep.get(`/v1/records/companies/${empty.data.id}`)).status).toBe(200);
    expect((await rep.del(`/v1/records/contacts/${ct.data.id}`)).status).toBe(200);
    // 老板在这家公司下建了商机（业务员看不到也要拦）
    const opp = await j<Created>(await boss.post("/v1/records/opportunities", { name: "老板的商机", companyId: withContact.data.id, source: "website" }));
    expect((await rep.del(`/v1/records/companies/${withContact.data.id}`)).status).toBe(409);
    expect((await boss.del(`/v1/records/opportunities/${opp.data.id}`)).status).toBe(200);
    expect((await rep.del(`/v1/records/companies/${withContact.data.id}`)).status).toBe(200);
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

  it("高扇出删除（2 个商机连着 6000 个任务）：连带明细在库里处理，SQL 次数和扇出无关，逐条审计同一 request_id；混一条不能删的整批回滚", async () => {
    const boss = await as("a", "admin");
    const me = (await fixtures()).tenants.a.users.admin.id;
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "扇出公司", source: "website" }));
    const mk = async (name: string) =>
      (await j<Created>(await boss.post("/v1/records/opportunities", { name, companyId: co.data.id, source: "website" }))).data.id;
    const [o1, o2, small, locked] = [await mk("扇出一"), await mk("扇出二"), await mk("扇出小"), await mk("有审批")];
    const tasks = (opp: string, n: number, alsoCompany: boolean) =>
      admin((c) =>
        c.query(
          `INSERT INTO app.tasks (tenant_id, name, owner_id, created_by, opportunity_id, company_id)
           SELECT o.tenant_id, '扇出任务 ' || g, $2, $2, o.id, CASE WHEN $4 THEN o.company_id END FROM app.opportunities o, generate_series(1, $3) g WHERE o.id = $1`,
          [opp, me, n, alsoCompany],
        ),
      );
    await tasks(o1, 3000, false);
    await tasks(o2, 2000, false);
    await tasks(o2, 1000, true); // 同时挂公司：保留并解除商机关联
    await tasks(small, 1, false);
    await admin((c) =>
      c.query(
        "INSERT INTO app.approvals (tenant_id, name, opportunity_id, topic, owner_id, created_by) SELECT tenant_id, '折扣', id, 'discount', $2, $2 FROM app.opportunities WHERE id = $1",
        [locked, me],
      ),
    );
    const count = (sqlText: string, args: unknown[]) => admin(async (c) => Number((await c.query<{ n: string }>(sqlText, args)).rows[0]!.n));
    const live = (opp: string) => count("SELECT count(*) AS n FROM app.tasks WHERE opportunity_id = $1 AND deleted_at IS NULL", [opp]);

    // 混一条有审批的：409，任务一条没动，也没留审计
    const auditBefore = await count("SELECT count(*) AS n FROM app.audit_log WHERE action LIKE 'task.%'", []);
    const res = await countedPost(boss, "/v1/records/opportunities/bulk", { ids: [o1, o2, locked], action: "delete" });
    expect(res.status).toBe(409);
    expect([await live(o1), await live(o2)]).toEqual([3000, 3000]);
    expect(await count("SELECT count(*) AS n FROM app.audit_log WHERE action LIKE 'task.%'", [])).toBe(auditBefore);

    // 扇出 1 个任务和 6000 个任务：SQL 次数相同
    queries = 0;
    expect((await countedPost(boss, "/v1/records/opportunities/bulk", { ids: [small], action: "delete" })).status).toBe(200);
    const smallQueries = queries;
    queries = 0;
    const heap = process.memoryUsage().heapUsed;
    const big = await countedPost(boss, "/v1/records/opportunities/bulk", { ids: [o1, o2], action: "delete" });
    expect(big.status).toBe(200);
    expect(queries).toBe(smallQueries);
    expect(process.memoryUsage().heapUsed - heap).toBeLessThan(20 * 1024 * 1024);
    const rid = big.headers.get("x-request-id");
    const byAction = await admin(async (c) =>
      Object.fromEntries(
        (await c.query<{ action: string; n: string }>("SELECT action, count(*) AS n FROM app.audit_log WHERE request_id = $1 GROUP BY action", [rid])).rows.map(
          (r) => [r.action, Number(r.n)],
        ),
      ),
    );
    expect(byAction).toEqual({ "record.delete": 2, "task.cascadeDelete": 5000, "task.detached": 1000 });
    const head = await admin((c) =>
      c.query<{ changes: Record<string, unknown> }>(
        "SELECT changes FROM app.audit_log WHERE request_id = $1 AND action = 'record.delete' ORDER BY id LIMIT 1",
        [rid],
      ),
    );
    const { batchId, ...summary } = head.rows[0]!.changes as { batchId: string };
    expect(summary).toEqual({ batchSize: 2, deletedTasks: 5000, detachedTasks: 1000, clearedLeads: 0 });
    expect(batchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await count("SELECT count(*) AS n FROM app.tasks WHERE company_id = $1 AND opportunity_id IS NULL AND deleted_at IS NULL", [co.data.id])).toBe(1000);
  });

  it("恢复批次用服务端生成的 batchId：两次删除即使带同一个请求号，主记录和连带审计也各归各批（DQ-02）", async () => {
    const boss = await as("a", "admin");
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "批次公司", source: "website" }));
    const mk = async (name: string) =>
      (await j<Created>(await boss.post("/v1/records/opportunities", { name, companyId: co.data.id, source: "website" }))).data.id;
    const [o1, o2] = [await mk("批次一"), await mk("批次二")];
    const t1 = await j<Created>(await boss.post("/v1/records/tasks", { name: "批次一任务", status: "open", opportunityId: o1 }));
    const t2 = await j<Created>(await boss.post("/v1/records/tasks", { name: "批次二任务", status: "open", opportunityId: o2 }));
    const rid = `same-${Date.now()}`; // 调用方可以传请求号，两次业务操作撞号
    const del = (id: string) =>
      counted.request("/v1/records/opportunities/bulk", {
        method: "POST",
        headers: { ...boss.auth, "content-type": "application/json", "x-request-id": rid },
        body: JSON.stringify({ ids: [id], action: "delete" }),
      });
    expect((await del(o1)).status).toBe(200);
    expect((await del(o2)).status).toBe(200);
    const rows = (
      await admin((c) =>
        c.query<{ action: string; record_id: string; batch: string }>(
          "SELECT action, record_id, changes->>'batchId' AS batch FROM app.audit_log WHERE request_id = $1 ORDER BY id",
          [rid],
        ),
      )
    ).rows;
    const batchOf = (id: string) => rows.find((r) => r.record_id === id)!.batch;
    expect(batchOf(o1)).toBeTruthy();
    expect(batchOf(o1)).not.toBe(batchOf(o2));
    expect(batchOf(t1.data.id)).toBe(batchOf(o1));
    expect(batchOf(t2.data.id)).toBe(batchOf(o2));
    // 按批次取回：每批只有自己的主记录和连带任务
    const group = (b: string) =>
      rows
        .filter((r) => r.batch === b)
        .map((r) => `${r.action}:${r.record_id}`)
        .sort();
    expect(group(batchOf(o1))).toEqual([`record.delete:${o1}`, `task.cascadeDelete:${t1.data.id}`].sort());
    expect(group(batchOf(o2))).toEqual([`record.delete:${o2}`, `task.cascadeDelete:${t2.data.id}`].sort());
    // 这次请求号下的每条审计都带批次标识
    expect(rows.every((r) => r.batch)).toBe(true);
  });
});
