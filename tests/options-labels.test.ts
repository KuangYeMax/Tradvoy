import { describe, expect, it } from "vitest";
import { admin, as, j } from "./helpers.ts";

type Option = { id: string; key: string; label: string; labels: Record<string, string>; [key: string]: unknown };
describe("管理员修改选项显示名", () => {
  it("只改本公司名称、多语言合并，内置业务键不变，审计只记真正修改", async () => {
    const owner = await as("a", "admin");
    const sales = await as("a", "sales-manager");
    const outside = await as("b", "admin");
    const me = await j<{ tenant: { id: string }; user: { id: string } }>(await owner.get("/v1/auth/me"));
    const read = async (who: typeof owner) => {
      const r = await j<{ data: Option[] }>(await who.get("/v1/options?set=leadStatus"));
      return r.data.find((o) => o.key === "new")!;
    };
    const old = await read(owner);
    const elsewhere = await read(outside);
    expect(old.builtin).toBe(true);
    const url = "/v1/options/" + old.id + "/labels";
    const name = "新线索（公司名）";
    expect((await sales.patch(url, { label: name })).status).toBe(403);
    expect((await outside.patch(url, { label: name })).status).toBe(404);
    expect((await owner.patch(url, { kind: "converted", label: name })).status).toBe(400);
    expect((await owner.patch(url, { labels: { "en-GB": "Not a configured locale" } })).status).toBe(400);
    expect((await owner.patch(url, { label: "  " })).status).toBe(400);
    expect((await owner.patch(url, { labels: {} })).status).toBe(400);
    const patch = { label: " " + name + " ", labels: { "zh-CN": "公司新线索" } };
    expect((await owner.patch(url, patch)).status).toBe(200);
    expect((await owner.patch(url, patch)).status).toBe(200);
    const [en, vi] = await Promise.all([owner.patch(url, { labels: { "en-US": "New enquiry" } }), owner.patch(url, { labels: { "vi-VN": "Khách hàng mới" } })]);
    expect([en.status, vi.status]).toEqual([200, 200]);
    expect(await read(owner)).toEqual({
      ...old,
      label: name,
      labels: { ...old.labels, "zh-CN": "公司新线索", "en-US": "New enquiry", "vi-VN": "Khách hàng mới" },
    });
    expect(await read(outside)).toEqual(elsewhere);

    const made = await owner.post("/v1/records/leads", { name: "改名后按编号新建", source: "website" });
    expect(made.status).toBe(201);
    expect((await j<{ data: { statusId: string } }>(made)).data.statusId).toBe(old.id);
    expect((await owner.patch(url, { label: null, labels: { "zh-CN": null } })).status).toBe(200);
    const after = await read(owner);
    expect(after.label).toBe("");
    expect(after.labels).not.toHaveProperty("zh-CN");
    expect(after.labels["en-US"]).toBe("New enquiry");
    const rows = await admin(
      async (db) =>
        (await db.query("select actor_id, tenant_id, changes from app.audit_log where action = 'option.rename' and record_id = $1 order by id", [old.id])).rows,
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ actor_id: me.user.id, tenant_id: me.tenant.id, changes: { label: [old.label, name] } });
    expect(
      rows.every((r) => r.actor_id === me.user.id && r.tenant_id === me.tenant.id && Object.keys(r.changes).every((k) => ["label", "labels"].includes(k))),
    ).toBe(true);
  });
  it("管理员分组分页：同排序值有稳定次序，各公司独立并保留内置与已归档项", async () => {
    const owner = await as("a", "admin");
    const sales = await as("a", "sales-manager");
    const outsider = await as("b", "admin");
    const me = (await j<{ tenant: { id: string } }>(await owner.get("/v1/auth/me"))).tenant;
    await admin((db) =>
      db.query(
        "insert into app.options(tenant_id,set_key,key,label,sort,archived_at) values ($1,'leadStatus','manageArchived','我的已归档项',990, now()),($1,'leadStatus','manageActive','我的启用项',990,null)",
        [me.id],
      ),
    );
    const url = "/v1/options/manage?set=leadStatus";
    const old = await owner.get("/v1/options?set=leadStatus");
    expect(old.status).toBe(200);
    const { data: legacy } = await j<{ data: Option[] }>(old);
    const full = await j<{ data: Option[]; meta: { hasMore: boolean } }>(await owner.get(url + "&pageSize=100"));
    expect(full.meta.hasMore).toBe(false);
    expect(new Set(full.data.map((r) => r.id))).toEqual(new Set(legacy.map((r) => r.id)));
    expect(full.data.find((r) => r.key === "new")?.builtin).toBe(true);
    expect(full.data.find((r) => r.key === "manageArchived")?.archived).toBe(true);
    expect(full.data.find((r) => r.key === "manageActive")?.archived).toBe(false);
    const collect = async () => {
      const ids: string[] = [];
      for (let page = 1; page <= full.data.length; page++) {
        const response = await owner.get(url + "&pageSize=1&page=" + page);
        expect(response.status).toBe(200);
        const item = await j<{ data: Option[]; meta: { page: number; pageSize: number; hasMore: boolean } }>(response);
        expect(item.meta).toEqual({ page, pageSize: 1, hasMore: page < full.data.length });
        expect(item.data).toHaveLength(1);
        ids.push(item.data[0]!.id);
      }
      return ids;
    };
    expect(await collect()).toEqual(full.data.map((r) => r.id));
    expect(await collect()).toEqual(full.data.map((r) => r.id));
    expect((await sales.get(url)).status).toBe(403);
    const outside = await j<{ data: Option[] }>(await outsider.get(url));
    const ownIds = new Set(full.data.map((r) => r.id));
    expect(outside.data.some((r) => ownIds.has(r.id))).toBe(false);
    expect((await owner.get("/v1/options/manage")).status).toBe(400);
    expect((await owner.get(url + "&pageSize=101")).status).toBe(400);
    expect((await owner.get(url + "&page=0")).status).toBe(400);
  });
});
