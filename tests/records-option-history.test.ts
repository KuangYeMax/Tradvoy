import { Kysely, PostgresDialect } from "kysely";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { describe, expect, it } from "vitest";
import { admin, as, j, pool } from "./helpers.ts";

describe("选项名历史快照", () => {
  it("实际修改生成一条快照，改名字典后仍保留原多语言显示名", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const me = await j<{ tenant: { id: string } }>(await a.get("/v1/auth/me"));
    const historyId = await admin(
      async (db) =>
        (
          await db.query<{ id: string }>(
            "insert into app.options(tenant_id, set_key, key, label, labels, sort) values ($1, 'leadStatus', 'historyCapture', $2, $3::jsonb, 900) returning id",
            [me.tenant.id, "旧默认名称", JSON.stringify({ "zh-CN": "改名前中文", "en-US": "Historical English" })],
          )
        ).rows[0]!.id,
    );
    const created = await a.post("/v1/records/leads", { name: "历史快照测试", source: "website" });
    expect(created.status).toBe(201);
    const lead = (await j<{ data: { id: string; statusId: string } }>(created)).data;
    const path = "/v1/records/leads/" + lead.id;
    expect((await a.patch(path, { statusId: historyId })).status).toBe(200);
    expect((await a.patch(path, { statusId: historyId })).status).toBe(200);
    await admin((db) =>
      db.query("update app.options set label = $1, labels = $2::jsonb where tenant_id = $3 and id = $4", [
        "当前默认名称",
        JSON.stringify({ "zh-CN": "改名后中文", "en-US": "Current English" }),
        me.tenant.id,
        historyId,
      ]),
    );
    type Event = { action: string; changes: Record<string, unknown>; optionLabels?: Record<string, unknown> };
    const events = (await j<{ data: Event[] }>(await a.get(path + "/timeline"))).data;
    const updates = events.filter((e) => e.action === "record.update");
    expect(updates).toHaveLength(1);
    const event = updates[0]!;
    expect(event.changes).toEqual({ statusId: [lead.statusId, historyId] });
    expect(Object.keys(event.optionLabels ?? {}).sort()).toEqual([lead.statusId, historyId].sort());
    expect(event.optionLabels?.[historyId]).toEqual({
      set: "leadStatus",
      key: "historyCapture",
      label: "旧默认名称",
      labels: { "zh-CN": "改名前中文", "en-US": "Historical English" },
    });
    const current = await j<{ data: Array<{ id: string; label: string }> }>(await a.get("/v1/options?set=leadStatus"));
    expect(current.data.find((o) => o.id === historyId)?.label).toBe("当前默认名称");
    expect((await b.get(path + "/timeline")).status).toBe(404);
  });
  it("批量 2 条和 10 条只批查一次快照，每项只存自己的前后标签", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const me = await j<{ tenant: { id: string } }>(await a.get("/v1/auth/me"));
    const opts = await admin(
      async (db) =>
        (
          await db.query<{ id: string; key: string }>(
            "insert into app.options(tenant_id,set_key,key,label,sort) values ($1,'leadStatus','historyLeft','批量左侧旧名',901),($1,'leadStatus','historyRight','批量右侧旧名',902),($1,'leadStatus','historyTarget','批量目标旧名',903) returning id,key",
            [me.tenant.id],
          )
        ).rows,
    );
    const option = (k: string) => opts.find((r) => r.key === k)!.id;
    const [left, right, target] = ["historyLeft", "historyRight", "historyTarget"].map(option) as [string, string, string];
    const lead = async (who: typeof a, title: string) => {
      const r = await who.post("/v1/records/leads", { name: title, source: "website" });
      expect(r.status).toBe(201);
      return (await j<{ data: { id: string } }>(r)).data.id;
    };
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const id = await lead(a, "批量历史 " + i);
      expect((await a.patch("/v1/records/leads/" + id, { statusId: i % 2 === 0 ? left : right })).status).toBe(200);
      ids.push(id);
    }

    const statements: string[] = [];
    const counted = new Kysely<DB>({
      dialect: new PostgresDialect({ pool }),
      log: (e) => {
        if (e.level === "query") statements.push(e.query.sql);
      },
    });
    const app = buildApp(counted);
    const bulk = (items: string[], statusId: string) =>
      app.request("/v1/records/leads/bulk", {
        method: "POST",
        headers: { ...a.auth, "content-type": "application/json" },
        body: JSON.stringify({ ids: items, action: "update", patch: { statusId } }),
      });
    const measure = async (items: string[], expectedLookups: number) => {
      statements.length = 0;
      expect((await bulk(items, target)).status).toBe(200);
      expect(statements.filter((s) => s.includes('from "app"."options"') && s.includes('"label", "labels"'))).toHaveLength(expectedLookups);
      return statements.length;
    };
    const two = await measure(ids.slice(0, 2), 1);
    const ten = await measure(ids.slice(2), 1);
    expect(two).toBe(ten);
    await measure(ids.slice(0, 2), 0);

    const bId = await lead(b, "别公司的批量历史");
    expect((await bulk([ids[0]!, bId], right)).status).toBe(404);
    await admin((db) =>
      db.query("update app.options set label = '改名后' where tenant_id = $1 and id = any($2::uuid[])", [me.tenant.id, [left, right, target]]),
    );

    type Event = { action: string; changes: Record<string, unknown>; optionLabels?: Record<string, { label: string }> };
    for (const [index, id] of ids.slice(0, 2).entries()) {
      const from = index === 0 ? left : right;
      const events = (await j<{ data: Event[] }>(await a.get("/v1/records/leads/" + id + "/timeline"))).data;
      const updates = events.filter((e) => e.action === "record.update");
      expect(updates).toHaveLength(2); // 初始准备一次 + 批量一次；无变化和整批拒绝无审计
      const item = updates.find((e) => Array.isArray(e.changes.statusId) && e.changes.statusId[1] === target)!;
      expect(item.changes.statusId).toEqual([from, target]);
      expect(Object.keys(item.optionLabels ?? {}).sort()).toEqual([from, target].sort());
      expect(item.optionLabels?.[from]?.label).toBe(index === 0 ? "批量左侧旧名" : "批量右侧旧名");
      expect(item.optionLabels?.[target]?.label).toBe("批量目标旧名");
    }
  });
  it("商机整批进入赢单时同公司只记一次历史，并保留各自原状态名", async () => {
    const a = await as("a", "admin");
    const b = await as("b", "admin");
    const me = await j<{ tenant: { id: string } }>(await a.get("/v1/auth/me"));
    const prior = await admin(
      async (db) =>
        (
          await db.query<{ id: string; key: string }>(
            "insert into app.options(tenant_id,set_key,key,label,sort) values ($1,'companyStatus','wonHistoryLeft','回写前公司甲',911),($1,'companyStatus','wonHistoryRight','回写前公司乙',912) returning id,key",
            [me.tenant.id],
          )
        ).rows,
    );
    const stages = (await j<{ data: Array<{ id: string; key: string }> }>(await a.get("/v1/options?set=stage"))).data;
    const won = stages.find((o) => o.key === "won")!.id;
    const current = (await j<{ data: Array<{ id: string; key: string }> }>(await a.get("/v1/options?set=companyStatus"))).data.find(
      (o) => o.key === "customer",
    )!.id;
    const created: Array<{ id: string; status: { id: string; key: string } }> = [];
    const opportunities: string[] = [];
    for (const status of prior) {
      const company = await a.post("/v1/records/companies", { name: "回写历史客户 " + status.key, source: "website", statusId: status.id });
      expect(company.status).toBe(201);
      const id = (await j<{ data: { id: string } }>(company)).data.id;
      created.push({ id, status });
      for (const n of [1, 2]) {
        const made = await a.post("/v1/records/opportunities", { name: "回写历史商机 " + status.key + n, source: "website", companyId: id });
        expect(made.status).toBe(201);
        opportunities.push((await j<{ data: { id: string } }>(made)).data.id);
      }
    }
    const run = () => a.post("/v1/records/opportunities/bulk", { action: "update", ids: opportunities, patch: { stageId: won } });
    expect((await run()).status).toBe(200);
    expect((await run()).status).toBe(200);
    await admin((db) =>
      db.query("update app.options set label = '已改名' where tenant_id = $1 and id = any($2::uuid[])", [me.tenant.id, prior.map((o) => o.id)]),
    );
    type Event = { action: string; changes: Record<string, unknown>; optionLabels?: Record<string, { key: string; label: string }> };
    for (const { id, status } of created) {
      const path = "/v1/records/companies/" + id;
      expect((await j<{ data: { statusId: string } }>(await a.get(path))).data.statusId).toBe(current);
      const timeline = await j<{ data: Event[] }>(await a.get(path + "/timeline"));
      const changes = timeline.data.filter((e) => e.action === "record.update");
      expect(changes).toHaveLength(1);
      expect(changes[0]?.changes).toEqual({ statusId: [status.id, current] });
      expect(changes[0]?.optionLabels?.[status.id]?.label).toBe(status.key === "wonHistoryLeft" ? "回写前公司甲" : "回写前公司乙");
      expect(changes[0]?.optionLabels?.[current]?.key).toBe("customer");
      expect(Object.keys(changes[0]?.optionLabels ?? {}).sort()).toEqual([status.id, current].sort());
      expect((await b.get(path + "/timeline")).status).toBe(404);
    }
  });
});
