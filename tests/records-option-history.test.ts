import { describe, expect, it } from "vitest";
import { admin, as, j } from "./helpers.ts";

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
});
