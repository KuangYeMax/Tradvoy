// 状态规则：L-03/L-06/L-08/L-09、C-05/C-06、O-06–O-09；单条修改和批量修改走同一套规则。
import { Kysely, PostgresDialect } from "kysely";
import { describe, expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { admin, as, fixtures, j, pool, type Client } from "./helpers.ts";

let queries = 0;
const counted = buildApp(new Kysely<DB>({ dialect: new PostgresDialect({ pool }), log: (e) => void (e.level === "query" && queries++) }));

type Rec = {
  data: {
    id: string;
    statusId?: string;
    stageId?: string;
    invalidReasonId?: string | null;
    lostReasonId?: string | null;
    pauseReasonId?: string | null;
    resumeAt?: string | null;
  };
};
type Err = { error: { code: string; details?: { path: string; message: string }[] } };

async function opts(c: Client, set: string): Promise<Record<string, string>> {
  const r = await j<{ data: { id: string; key: string }[] }>(await c.get(`/v1/options?set=${set}`));
  return Object.fromEntries(r.data.map((o) => [o.key, o.id]));
}
const col = (table: string, column: string, id: string) =>
  admin(async (c) => (await c.query(`select ${column} as v from app.${table} where id = $1`, [id])).rows[0]?.v as unknown);

describe("线索状态（L-03/L-06/L-08/L-09）", () => {
  it("新建固定新线索；无效必选原因，改回清原因；不能直接选已转化；已转化只读", async () => {
    const a = await as("a", "admin");
    const st = await opts(a, "leadStatus");
    const why = Object.values(await opts(a, "invalidReason"))[0]!;
    expect((await a.post("/v1/records/leads", { name: "直接建成跟进中", source: "website", statusId: st.working })).status).toBe(400);
    const lead = await j<Rec>(await a.post("/v1/records/leads", { name: "状态规则", source: "website" }));
    expect(lead.data.statusId).toBe(st.new);
    const url = `/v1/records/leads/${lead.data.id}`;
    expect((await a.patch(url, { statusId: st.working })).status).toBe(200);
    const noWhy = await a.patch(url, { statusId: st.invalid });
    expect(noWhy.status).toBe(400);
    expect((await j<Err>(noWhy)).error.details?.[0]?.path).toBe("invalidReasonId");
    expect((await j<Rec>(await a.patch(url, { statusId: st.invalid, invalidReasonId: why }))).data.invalidReasonId).toBe(why);
    expect((await a.patch(url, { invalidReasonId: null })).status).toBe(400); // 无效时原因不能清空
    expect((await j<Rec>(await a.patch(url, { statusId: st.nurturing }))).data.invalidReasonId).toBeNull();
    expect((await a.patch(url, { invalidReasonId: why })).status).toBe(400); // 非无效状态不能单独填原因
    expect((await a.patch(url, { statusId: st.converted })).status).toBe(400);
    await admin((c) => c.query("update app.leads set converted_at = now() where id = $1", [lead.data.id]));
    const ro = await a.patch(url, { name: "改不了" });
    expect(ro.status).toBe(409);
    expect((await j<Err>(ro)).error.code).toBe("RECORD_READONLY");
    expect((await a.post("/v1/records/leads/bulk", { ids: [lead.data.id], action: "update", patch: { city: "也改不了" } })).status).toBe(409);
  });
});

describe("公司和商机状态（C-05/C-06/O-06–O-09）", () => {
  it("流失必选原因；输单 / 暂停必选原因并记关闭时间；赢单公司变成交客户并留变更记录；重开全部清掉", async () => {
    const a = await as("a", "admin");
    const cs = await opts(a, "companyStatus");
    const sg = await opts(a, "stage");
    const churn = Object.values(await opts(a, "churnReason"))[0]!;
    const lost = Object.values(await opts(a, "lostReason"))[0]!;
    const pause = Object.values(await opts(a, "pauseReason"))[0]!;
    const co = await j<Rec>(await a.post("/v1/records/companies", { name: "状态规则公司", source: "website" }));
    const cu = `/v1/records/companies/${co.data.id}`;
    expect((await a.patch(cu, { statusId: cs.churned })).status).toBe(400);
    expect((await a.patch(cu, { statusId: cs.churned, churnReasonId: churn })).status).toBe(200);
    expect((await j<{ data: { churnReasonId: string | null } }>(await a.patch(cu, { statusId: cs.prospect }))).data.churnReasonId).toBeNull();

    const opp = await j<Rec>(await a.post("/v1/records/opportunities", { name: "状态规则商机", companyId: co.data.id, source: "website", currency: "USD" }));
    const ou = `/v1/records/opportunities/${opp.data.id}`;
    expect((await a.patch(ou, { stageId: sg.lost })).status).toBe(400);
    expect((await a.patch(ou, { stageId: sg.lost, lostReasonId: lost })).status).toBe(200);
    expect(await col("opportunities", "closed_at", opp.data.id)).not.toBeNull();
    expect((await a.patch(ou, { stageId: sg.paused })).status).toBe(400);
    const paused = await j<Rec>(await a.patch(ou, { stageId: sg.paused, pauseReasonId: pause, resumeAt: "2027-01-15" }));
    expect(paused.data).toMatchObject({ lostReasonId: null, pauseReasonId: pause });
    expect(paused.data.resumeAt).toBe("2027-01-15"); // 日期原样返回，不按时区折算
    expect(await col("opportunities", "closed_at", opp.data.id)).toBeNull();
    const reopened = await j<Rec>(await a.patch(ou, { stageId: sg.proposal }));
    expect(reopened.data).toMatchObject({ pauseReasonId: null, resumeAt: null });

    const bulkWon = await a.post("/v1/records/opportunities/bulk", { ids: [opp.data.id], action: "update", patch: { stageId: sg.won } });
    expect(bulkWon.status).toBe(200);
    expect(await col("opportunities", "closed_at", opp.data.id)).not.toBeNull();
    expect((await j<{ data: { statusId: string } }>(await a.get(cu))).data.statusId).toBe(cs.customer);
    const trail = await admin(
      async (c) =>
        (await c.query("select changes from app.audit_log where record_id = $1 and action = 'record.update' order by id desc limit 1", [co.data.id])).rows[0]
          ?.changes as Record<string, unknown>,
    );
    expect(trail).toMatchObject({ via: "opportunity.won", statusId: [cs.prospect, cs.customer] });
    expect((await a.post("/v1/records/opportunities/bulk", { ids: [opp.data.id], action: "update", patch: { stageId: sg.lost } })).status).toBe(400);
  });
});

describe("复审 7355971455：赢单回写只在真正进入赢单时、集合式审计、新线索按内置标识", () => {
  it("同阶段重提赢单不回写公司、不刷新关闭时间；混合批次只处理真正进入赢单的", async () => {
    const a = await as("a", "admin");
    const cs = await opts(a, "companyStatus");
    const sg = await opts(a, "stage");
    const co1 = await j<Rec>(await a.post("/v1/records/companies", { name: "重提赢单公司", source: "website" }));
    const co2 = await j<Rec>(await a.post("/v1/records/companies", { name: "混合批次公司", source: "website" }));
    const o1 = await j<Rec>(await a.post("/v1/records/opportunities", { name: "已赢单", companyId: co1.data.id, source: "website", currency: "USD" }));
    const o2 = await j<Rec>(await a.post("/v1/records/opportunities", { name: "本次赢单", companyId: co2.data.id, source: "website", currency: "USD" }));
    expect((await a.patch(`/v1/records/opportunities/${o1.data.id}`, { stageId: sg.won })).status).toBe(200);
    await admin((c) => c.query("update app.opportunities set closed_at = '2026-01-01T00:00:00Z' where id = $1", [o1.data.id]));
    // 业务员后来手工把公司改回「合格」
    expect((await a.patch(`/v1/records/companies/${co1.data.id}`, { statusId: cs.qualified })).status).toBe(200);
    const closed1 = async () => new Date(String(await col("opportunities", "closed_at", o1.data.id))).toISOString();
    const status1 = async () => (await j<{ data: { statusId: string } }>(await a.get(`/v1/records/companies/${co1.data.id}`))).data.statusId;

    expect((await a.patch(`/v1/records/opportunities/${o1.data.id}`, { stageId: sg.won, name: "已赢单（改名）" })).status).toBe(200);
    expect(await status1()).toBe(cs.qualified);
    expect(await closed1()).toBe("2026-01-01T00:00:00.000Z");

    const res = await a.post("/v1/records/opportunities/bulk", { ids: [o1.data.id, o2.data.id], action: "update", patch: { stageId: sg.won } });
    expect(res.status).toBe(200);
    expect(await status1()).toBe(cs.qualified);
    expect(await closed1()).toBe("2026-01-01T00:00:00.000Z");
    expect((await j<{ data: { statusId: string } }>(await a.get(`/v1/records/companies/${co2.data.id}`))).data.statusId).toBe(cs.customer);
    expect(await col("opportunities", "closed_at", o2.data.id)).not.toBeNull();
  });

  it("批量赢单跨 1 家和 6 家公司 SQL 次数相同，每家一条变更记录；整批没权限时公司也不改", async () => {
    const boss = await as("a", "admin");
    const sg = await opts(boss, "stage");
    const cs = await opts(boss, "companyStatus");
    const make = async (n: number, tag: string) => {
      const ids: string[] = [];
      const companies: string[] = [];
      for (let i = 0; i < n; i++) {
        const co = await j<Rec>(await boss.post("/v1/records/companies", { name: `${tag} 公司 ${i}`, source: "website" }));
        companies.push(co.data.id);
        ids.push(
          (await j<Rec>(await boss.post("/v1/records/opportunities", { name: `${tag} ${i}`, companyId: co.data.id, source: "website", currency: "USD" }))).data
            .id,
        );
      }
      return { ids, companies };
    };
    const run = async (ids: string[]) => {
      queries = 0;
      const res = await counted.request("/v1/records/opportunities/bulk", {
        method: "POST",
        headers: { ...boss.auth, "content-type": "application/json" },
        body: JSON.stringify({ ids, action: "update", patch: { stageId: sg.won } }),
      });
      expect(res.status).toBe(200);
      return queries;
    };
    const one = await make(1, "赢单一家");
    const six = await make(6, "赢单六家");
    expect(await run(six.ids)).toBe(await run(one.ids));
    const trail = await admin(
      async (c) =>
        (
          await c.query("select count(*)::int as n from app.audit_log where record_id = any($1::uuid[]) and changes->>'via' = 'opportunity.won'", [
            six.companies,
          ])
        ).rows[0].n as number,
    );
    expect(trail).toBe(6);

    // 回滚：业务员批量赢单，里面有一条不是他的 → 403，他自己那条的公司也不变
    const rep = await as("a", "sales-representative");
    const co = await j<Rec>(await rep.post("/v1/records/companies", { name: "回滚公司", source: "website" }));
    const mine = await j<Rec>(await rep.post("/v1/records/opportunities", { name: "业务员的", companyId: co.data.id, source: "website", currency: "USD" }));
    const others = await make(1, "老板的赢单");
    const denied = await rep.post("/v1/records/opportunities/bulk", { ids: [mine.data.id, others.ids[0]], action: "update", patch: { stageId: sg.won } });
    expect(denied.status).toBe(403);
    expect((await j<{ data: { statusId: string } }>(await rep.get(`/v1/records/companies/${co.data.id}`))).data.statusId).not.toBe(cs.customer);
  });

  it("新线索默认取内置「新线索」，选项重排后也一样", async () => {
    const a = await as("a", "admin");
    const st = await opts(a, "leadStatus");
    const tenant = (await fixtures()).tenants.a.id;
    const sorts = await admin(async (c) => (await c.query("select id, sort from app.options where tenant_id = $1 and set_key = 'leadStatus'", [tenant])).rows);
    try {
      await admin((c) => c.query("update app.options set sort = -1 where id = $1", [st.working]));
      const lead = await j<Rec>(await a.post("/v1/records/leads", { name: "重排后新建", source: "website" }));
      expect(lead.data.statusId).toBe(st.new);
      expect((await a.post("/v1/records/leads", { name: "重排后选首项", source: "website", statusId: st.working })).status).toBe(400);
    } finally {
      await admin(async (c) => {
        for (const r of sorts) await c.query("update app.options set sort = $2 where id = $1", [r.id, r.sort]);
      });
    }
  });
});

describe("新建时按所选状态填原因（#4 复审 7356351289）", () => {
  it("新建公司选流失、商机选输单 / 暂停：没原因 400，带原因建成，输单记关闭时间、暂停留恢复日期", async () => {
    const a = await as("a", "admin");
    const cs = await opts(a, "companyStatus");
    const sg = await opts(a, "stage");
    const churn = Object.values(await opts(a, "churnReason"))[0]!;
    const lost = Object.values(await opts(a, "lostReason"))[0]!;
    const pause = Object.values(await opts(a, "pauseReason"))[0]!;
    expect((await a.post("/v1/records/companies", { name: "新建即流失", source: "website", statusId: cs.churned })).status).toBe(400);
    const co = await j<Rec>(await a.post("/v1/records/companies", { name: "新建即流失", source: "website", statusId: cs.churned, churnReasonId: churn }));
    expect(co.data.statusId).toBe(cs.churned);
    const base = { companyId: co.data.id, source: "website", currency: "USD" };
    expect((await a.post("/v1/records/opportunities", { ...base, name: "新建即输单", stageId: sg.lost })).status).toBe(400);
    const l = await j<Rec>(await a.post("/v1/records/opportunities", { ...base, name: "新建即输单", stageId: sg.lost, lostReasonId: lost }));
    expect(await col("opportunities", "closed_at", l.data.id)).not.toBeNull();
    const p = await j<Rec>(
      await a.post("/v1/records/opportunities", { ...base, name: "新建即暂停", stageId: sg.paused, pauseReasonId: pause, resumeAt: "2027-03-01" }),
    );
    expect(p.data).toMatchObject({ pauseReasonId: pause, resumeAt: "2027-03-01" });
  });
});
