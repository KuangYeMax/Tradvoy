import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admin, as, bound, client, fixtures, j, login, ownOnly, type Client } from "./helpers.ts";

const list = "/v1/records/leads";
const initial = list + "/board-initial";
type Card = { id: string; name: string; company: string | null; ownerId: string; updatedAt: string };

async function add(who: Client, name: string) {
  const r = await who.post(list, { name, company: "看板用合成公司", email: `board-${randomUUID()}@panel-regression.example`, source: "website" });
  expect(r.status).toBe(201);
  return (await j<{ data: Card }>(r)).data;
}

async function stage(leadId: string, archived = false) {
  const label = "test-" + randomUUID();
  return admin(async (db) => {
    const result = await db.query<{ id: string }>(
      `INSERT INTO app.options(tenant_id, set_key, key, label, sort, archived_at)
       SELECT tenant_id, 'leadStatus', $2, $2, 999, CASE WHEN $3::boolean THEN now() ELSE NULL END
       FROM app.leads WHERE id = $1 RETURNING id`,
      [leadId, label, archived],
    );
    return result.rows[0]!.id;
  });
}

async function board(who: Client) {
  const r = await who.get(initial);
  expect(r.status).toBe(200);
  return j<{ mode: "batch"; pageSize: number; total: number; columns: { id: string; count: number; cards: Card[] }[]; users: Record<string, string> }>(r);
}

describe("线索看板有界首屏", () => {
  it("和原列表字段、排序、可见范围一致；计数不截断，租户和仅本人范围不串数据", async () => {
    const owner = await as("a", "admin");
    const otherCompany = await as("b", "admin");
    const limited = await ownOnly(owner, { leads: { view: "own", create: true, edit: "own", delete: "none" } });
    const ownCard = await add(limited.who, "我的合成卡");
    const hidden = await add(owner, "权限排除的同公司合成卡");
    const foreign = await add(otherCompany, "别公司合成卡");
    const id = await stage(ownCard.id);
    const foreignStatus = await stage(foreign.id);
    await admin(async (db) => {
      await db.query("UPDATE app.leads SET status_id = $1 WHERE id = ANY($2::uuid[])", [id, [ownCard.id, hidden.id]]);
      await db.query("UPDATE app.leads SET status_id = $1 WHERE id = $2", [foreignStatus, foreign.id]);
      await db.query(
        `INSERT INTO app.leads(tenant_id, name, status_id, owner_id, source, created_by, updated_at)
         SELECT l.tenant_id, '合成看板卡 ' || n, l.status_id, l.owner_id, l.source, l.created_by, now() + make_interval(secs => n)
         FROM app.leads l CROSS JOIN generate_series(1, 24) n WHERE l.id = $1`,
        [hidden.id],
      );
    });
    const wide = await board(owner);
    expect(wide.mode).toBe("batch");
    expect(wide.pageSize).toBe(20);
    const column = wide.columns.find((key) => key.id === id)!;
    expect(column.count).toBe(26);
    expect(column.cards).toHaveLength(20);
    expect(wide.columns.some((r) => r.id === foreignStatus)).toBe(false);
    const normal = await owner.get(list + "?" + new URLSearchParams({ pageSize: "20", sort: "-updatedAt", filter: JSON.stringify({ statusId: id }) }));
    expect(normal.status).toBe(200);
    expect(column.cards.map((row) => row.id)).toEqual((await j<{ data: Card[] }>(normal)).data.map((row) => row.id));
    for (const row of column.cards) expect(Object.keys(row).sort()).toEqual(["company", "id", "name", "ownerId", "updatedAt"]);
    const restricted = await board(limited.who);
    expect(restricted.columns.find((r) => r.id === id)).toMatchObject({ count: 1, cards: [{ id: ownCard.id }] });
    expect(restricted.users[hidden.ownerId]).toBeUndefined();
    expect((await board(otherCompany)).columns.some((r) => r.id === id)).toBe(false);
    expect((await owner.del(list + "/" + hidden.id)).status).toBe(200);
    expect((await board(owner)).columns.find((r) => r.id === id)?.count).toBe(25);
    expect((await limited.who.get(list + "/not-a-board-route")).status).not.toBe(200);
  });
  it("归档列不显示但仍计入总数；超过批量上限时交回原路径", async () => {
    const platform = await login((await fixtures()).platformAdmin.email);
    const created = await platform.post("/v1/platform/tenants", {
      name: "首屏专用合成公司",
      adminEmail: `board-company-${randomUUID()}@panel-regression.example`,
    });
    expect(created.status).toBe(201);
    const { id: tenantId, link } = await j<{ id: string; link: string }>(created);
    const session = await client().post("/v1/public/invitations/accept", {
      token: link.split("/invite#")[1],
      name: "首屏测试管理员",
      password: "BoardTest#2026",
    });
    expect(session.status).toBe(200);
    const owner = await bound(session.headers.get("set-cookie")!.split(";")[0]);
    const active = await add(owner, "活跃列合成数据");
    const archived = await add(owner, "归档列合成数据");
    const hiddenColumn = await stage(archived.id, true);
    await admin((db) => db.query("UPDATE app.leads SET status_id = $1 WHERE id = $2", [hiddenColumn, archived.id]));
    const batch = await board(owner);
    expect(batch.total).toBe(2);
    expect(batch.columns.some((column) => column.id === hiddenColumn)).toBe(false);
    expect(batch.columns.flatMap((column) => column.cards.map((row) => row.id))).toEqual([active.id]);
    await admin((db) =>
      db.query(
        `INSERT INTO app.options (tenant_id, set_key, key, label, sort)
         SELECT $1, 'leadStatus', 'test-extra-' || n, '额外测试状态 ' || n, 999
         FROM generate_series(1, 25) n`,
        [tenantId],
      ),
    );
    const over = await owner.get(initial);
    expect(over.status).toBe(200);
    expect(await j(over)).toEqual({ mode: "fallback" });
  });
});
