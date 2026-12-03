import { describe, expect, it } from "vitest";
import { admin, as, j } from "./helpers.ts";

type Option = { id: string; key: string; sort: number; builtin: boolean; kind: string; probability: number | null; archived: boolean };

describe("管理员调整字典顺序", () => {
  it("同公司同组按编号移动，排序相同也稳定，内置含义不变且无操作不重复审计", async () => {
    const owner = await as("a", "admin");
    const sales = await as("a", "sales-manager");
    const outsider = await as("b", "admin");
    const me = await j<{ user: { id: string }; tenant: { id: string } }>(await owner.get("/v1/auth/me"));
    const read = async (who: typeof owner, set = "stage", managed = false) =>
      (await j<{ data: Option[] }>(await who.get(`/v1/options${managed ? "/manage" : ""}?set=${set}`))).data;
    const outsideBefore = await read(outsider);
    const otherBefore = await read(owner, "leadStatus");
    const initial = await read(owner);
    const source = initial.at(-1)!;
    const anchor = initial[0]!;
    await admin((db) =>
      db.query("update app.options set sort = $1 where tenant_id = $2 and id in ($3, $4)", [anchor.sort, me.tenant.id, source.id, anchor.id]),
    );
    const before = await read(owner);
    expect((await read(owner, "stage", true)).map((r) => r.id)).toEqual(before.map((r) => r.id));
    const url = `/v1/options/${source.id}/order`;
    const body = { set: "stage", anchorId: before[2]!.id, placement: "after" };
    expect((await sales.patch(url, body)).status).toBe(403);
    expect((await outsider.patch(url, body)).status).toBe(404);
    expect((await owner.patch(url, { ...body, anchorId: outsideBefore[0]!.id })).status).toBe(404);
    expect((await owner.patch(url, { ...body, anchorId: otherBefore[0]!.id })).status).toBe(404);
    expect((await owner.patch(url, { ...body, anchorId: source.id })).status).toBe(400);
    expect((await owner.patch(url, { ...body, kind: "won" })).status).toBe(400);
    expect(await read(owner)).toEqual(before);

    const outcomes = await Promise.all([owner.patch(url, body), owner.patch(url, body)]);
    expect(outcomes.map((r) => r.status)).toEqual([200, 200]);
    expect((await Promise.all(outcomes.map((r) => j<{ changed: boolean }>(r)))).map((r) => r.changed).sort()).toEqual([false, true]);
    const ordered = await read(owner);
    const expected = before.filter((r) => r.id !== source.id);
    const next = expected.findIndex((r) => r.id === body.anchorId) + 1;
    expected.splice(next, 0, source);
    expect(ordered.map(({ sort: _sort, ...r }) => r)).toEqual(expected.map(({ sort: _sort, ...r }) => r));
    expect((await read(owner, "stage", true)).map((r) => r.id)).toEqual(ordered.map((r) => r.id));
    expect(await read(outsider)).toEqual(outsideBefore);
    expect(await read(owner, "leadStatus")).toEqual(otherBefore);
    const rows = await admin(
      async (db) => (await db.query("select tenant_id, actor_id, changes from app.audit_log where action='option.reorder' and record_id=$1", [source.id])).rows,
    );
    expect(rows).toEqual([
      { tenant_id: me.tenant.id, actor_id: me.user.id, changes: { position: [before.findIndex((r) => r.id === source.id) + 1, next + 1] } },
    ]);
  });
});
