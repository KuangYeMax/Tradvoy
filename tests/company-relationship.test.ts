import { describe, expect, it } from "vitest";
import { as, j, type Client } from "./helpers.ts";

type Row = { data: { id: string; companyId: string | null } };
type ErrorResponse = { error: { code: string } };

const company = async (who: Client, name: string) => (await j<Row>(await who.post("/v1/records/companies", { name, source: "website" }))).data.id;

describe("C-15：公司与联系人、商机关联的一致性", () => {
  it("并发新增与删除：要么联系人建成、公司保留，要么删除成功、新关联被拒绝", async () => {
    const who = await as("a", "admin");
    const parent = await company(who, "新增与删除");
    const [created, deleted] = await Promise.all([
      who.post("/v1/records/contacts", { name: "关联联系人", companyId: parent, gender: "unknown" }),
      who.del(`/v1/records/companies/${parent}`),
    ]);
    if (created.status === 201) {
      expect(deleted.status).toBe(409);
      expect((await j<ErrorResponse>(deleted)).error.code).toBe("RECORD_DELETE_BLOCKED");
      expect((await j<Row>(created)).data.companyId).toBe(parent);
      expect((await who.get(`/v1/records/companies/${parent}`)).status).toBe(200);
    } else {
      expect(created.status).toBe(400);
      expect((await j<ErrorResponse>(created)).error.code).toBe("REFERENCE_INVALID");
      expect(deleted.status).toBe(200);
      expect((await who.get(`/v1/records/companies/${parent}`)).status).toBe(404);
    }
  });

  it("单条改关联和整批改关联都不能指向已删公司；失败保留原公司", async () => {
    const who = await as("a", "admin");
    const old = await company(who, "原公司");
    const removed = await company(who, "被删公司");
    const records = await Promise.all(
      ["关联商机一", "关联商机二"].map(async (name) => j<Row>(await who.post("/v1/records/opportunities", { name, companyId: old, source: "website" }))),
    );
    expect((await who.del(`/v1/records/companies/${removed}`)).status).toBe(200);
    const [first, second] = records.map((r) => r.data.id);
    const single = await who.patch(`/v1/records/opportunities/${first}`, { companyId: removed });
    expect(single.status).toBe(400);
    expect((await j<ErrorResponse>(single)).error.code).toBe("REFERENCE_INVALID");
    const batch = await who.post("/v1/records/opportunities/bulk", { action: "update", ids: [first, second], patch: { companyId: removed } });
    expect(batch.status).toBe(400);
    expect((await j<ErrorResponse>(batch)).error.code).toBe("REFERENCE_INVALID");
    for (const id of [first, second]) expect((await j<Row>(await who.get(`/v1/records/opportunities/${id}`))).data.companyId).toBe(old);
  });

  it("并发批量改关联与删除：两条商机只能一起迁移或一起留在原公司", async () => {
    const who = await as("a", "admin");
    const old = await company(who, "批量迁移起点");
    const dest = await company(who, "批量迁移终点");
    const ids = await Promise.all(
      ["批量并发一", "批量并发二"].map(
        async (name) => (await j<Row>(await who.post("/v1/records/opportunities", { name, companyId: old, source: "website" }))).data.id,
      ),
    );
    const [updated, deleted] = await Promise.all([
      who.post("/v1/records/opportunities/bulk", { action: "update", ids, patch: { companyId: dest } }),
      who.del(`/v1/records/companies/${dest}`),
    ]);
    const moved = updated.status === 200;
    if (moved) {
      expect(deleted.status).toBe(409);
      expect((await j<ErrorResponse>(deleted)).error.code).toBe("RECORD_DELETE_BLOCKED");
    } else {
      expect(updated.status).toBe(400);
      expect((await j<ErrorResponse>(updated)).error.code).toBe("REFERENCE_INVALID");
      expect(deleted.status).toBe(200);
    }
    for (const id of ids) expect((await j<Row>(await who.get(`/v1/records/opportunities/${id}`))).data.companyId).toBe(moved ? dest : old);
  });

  it("同一公司的两个商机并发赢单，均能保存且只回写一次公司状态", async () => {
    const who = await as("a", "admin");
    const parent = await company(who, "同公司并发赢单");
    const options = await j<{ data: { id: string; key: string }[] }>(await who.get("/v1/options?set=stage"));
    const won = options.data.find((o) => o.key === "won")!.id;
    const responses = await Promise.all(
      ["同期商机一", "同期商机二"].map((name) => who.post("/v1/records/opportunities", { name, companyId: parent, source: "website", stageId: won })),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    const history = await j<{ data: { action: string; changes: { statusId?: unknown } }[] }>(await who.get(`/v1/records/companies/${parent}/timeline`));
    expect(history.data.filter((x) => x.action === "record.update" && Array.isArray(x.changes.statusId))).toHaveLength(1);
  });
});
