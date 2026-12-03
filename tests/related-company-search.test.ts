import { expect, it } from "vitest";
import { as, j, ownOnly } from "./helpers.ts";

type Created = { data: { id: string } };
type Listed = { data: { id: string; companyId: string | null }[]; meta: { total: number } };
it.each(["contacts", "opportunities"] as const)("%s 仅从有权查看的关联公司名称查找到记录", async (object) => {
  const boss = await as("a", "admin");
  const other = await as("b", "admin");
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const { who: rep, id: repId } = await ownOnly(boss, { contacts: own });
  const create = async (who: typeof boss, path: string, body: Record<string, unknown>) => {
    const r = await who.post("/v1/records/" + path, { source: "website", ...(path === "contacts" ? { gender: "unknown" } : {}), ...body });
    expect(r.status, await r.clone().text()).toBe(201);
    return (await j<Created>(r)).data.id;
  };
  const visible = await create(boss, "companies", { name: "槐木贸易西区", ownerId: repId });
  const hidden = await create(boss, "companies", { name: "槐木贸易保密区" });
  const outside = await create(other, "companies", { name: "槐木贸易西区" });
  const ownHit = await create(boss, object, { name: "地勘业务一", companyId: visible, ownerId: repId });
  const hiddenHit = await create(boss, object, { name: "地勘业务二", companyId: hidden, ownerId: repId });
  await create(other, object, { name: "地勘业务三", companyId: outside });
  const list = async (who: typeof boss, q: string, extra: Record<string, string> = {}) => {
    const r = await who.get("/v1/records/" + object + "?" + new URLSearchParams({ q, ...extra }));
    expect(r.status).toBe(200);
    return j<Listed>(r);
  };
  expect((await list(rep, "槐木贸易西区")).data.map((r) => r.id)).toEqual([ownHit]);
  expect((await list(rep, "槐木贸易保密区")).meta.total).toBe(0);
  expect((await list(rep, "地勘业务二")).data).toEqual([expect.objectContaining({ id: hiddenHit, companyId: null })]);
  expect((await list(boss, "槐木贸易保密区")).data.map((r) => r.id)).toEqual([hiddenHit]);
  expect((await list(boss, "槐木贸易西区", { pageSize: "1", sort: "companyId" })).meta.total).toBe(1);
  const grouped = await rep.get(
    "/v1/records/" + object + "/groups?" + new URLSearchParams({ q: "槐木贸易保密区", by: object === "opportunities" ? "stageId" : "companyId" }),
  );
  expect(grouped.status).toBe(200);
  expect((await j<{ data: unknown[] }>(grouped)).data).toEqual([]);
  // 关联公司改名后用新名称可查，旧名称不再命中；不改联系人/商机自己的名称。
  const renamed = await boss.patch("/v1/records/companies/" + visible, { name: "槐木贸易新区" });
  expect(renamed.status).toBe(200);
  expect((await list(rep, "槐木贸易西区")).meta.total).toBe(0);
  expect((await list(rep, "槐木贸易新区")).data.map((r) => r.id)).toEqual([ownHit]);
  if (object === "opportunities") {
    const { who } = await ownOnly(boss, { opportunities: { ...own, view: "all" } });
    const searchGroups = (reader: typeof boss) => reader.get("/v1/records/opportunities/groups?by=stageId&q=" + encodeURIComponent("槐木贸易保密区"));
    expect((await j<{ data: unknown[] }>(await searchGroups(boss))).data).toHaveLength(1);
    expect((await j<{ data: unknown[] }>(await searchGroups(who))).data).toEqual([]);
  }
});
