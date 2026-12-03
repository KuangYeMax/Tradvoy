import { describe, expect, it } from "vitest";
import { admin, as, j, ownOnly, type Client } from "./helpers.ts";

type Created = { data: { id: string } };
type Listing = {
  data: { id: string; name: string; roleId: string | null; primary: boolean; canEditContact: boolean; email: string | null }[];
  next: string | null;
  canEdit: boolean;
};

async function record(who: Client, object: "companies" | "contacts" | "opportunities", fields: Record<string, unknown>) {
  const r = await who.post(`/v1/records/${object}`, { source: "website", ...(object === "contacts" ? { gender: "unknown" } : {}), ...fields });
  expect(r.status).toBe(201);
  return (await j<Created>(r)).data.id;
}

const roles = async (who: Client) => (await j<{ data: { id: string; key: string }[] }>(await who.get("/v1/options?set=contactRole"))).data;

describe("O-11 商机联系人及角色", () => {
  it("新建入口只取联系人创建权限，不能用商机编辑权限代替", async () => {
    const boss = await as("a", "admin");
    const { who, id } = await ownOnly(boss, { contacts: { view: "own", create: false, edit: "own", delete: "none" } });
    const companyId = await record(boss, "companies", { name: "新建入口测试公司", ownerId: id });
    const opportunityId = await record(who, "opportunities", { name: "可编辑但不能新建联系人", companyId });
    const path = `/v1/records/opportunities/${opportunityId}/contacts?mode=available`;
    expect(await j(await who.get(path))).toMatchObject({ canEdit: true, canCreateContact: false });
    expect(await j(await boss.get(path))).toMatchObject({ canEdit: true, canCreateContact: true });
  });

  it("分页区分已加入和其它在职联系人，添加、换角色和移除不覆盖其它人", async () => {
    const boss = await as("a", "admin");
    const companyId = await record(boss, "companies", { name: "角色演练公司" });
    const opp = await record(boss, "opportunities", { name: "角色演练商机", companyId });
    const a = await record(boss, "contacts", { name: "联系人一", companyId });
    const b = await record(boss, "contacts", { name: "联系人二", companyId });
    const former = await record(boss, "contacts", { name: "已离职", companyId, employed: false });
    const [r1, r2] = await roles(boss);
    const path = `/v1/records/opportunities/${opp}/contacts`;
    expect((await j<Listing>(await boss.get(`${path}?mode=available`))).data.map((x) => x.id).sort()).toEqual([a, b].sort());
    expect((await boss.post(path, { contactId: former, roleId: r1!.id })).status).toBe(404);
    expect((await boss.post(path, { contactId: a, roleId: r1!.id })).status).toBe(201);
    expect((await boss.post(path, { contactId: a, roleId: r2!.id })).status).toBe(409);
    expect((await boss.post(path, { contactId: b, roleId: r1!.id })).status).toBe(201);
    expect((await boss.patch(`${path}/${a}`, { roleId: r2!.id })).status).toBe(200);
    const items = await j<Listing>(await boss.get(path));
    expect(Object.fromEntries(items.data.map((x) => [x.id, x.roleId]))).toEqual({ [a]: r2!.id, [b]: r1!.id });
    expect((await boss.del(`${path}/${a}`)).status).toBe(200);
    expect((await boss.get(`/v1/records/contacts/${a}`)).status).toBe(200);
    expect((await j<Listing>(await boss.get(path))).data.map((x) => x.id)).toEqual([b]);

    await admin((c) =>
      c.query(
        "INSERT INTO app.contacts (tenant_id,name,company_id,owner_id,created_by) SELECT c.tenant_id,'分页联系人 '||i,c.id,c.owner_id,c.created_by FROM app.companies c CROSS JOIN generate_series(1,52) i WHERE c.id=$1",
        [companyId],
      ),
    );
    const first = await j<Listing>(await boss.get(`${path}?mode=available`));
    expect(first.data).toHaveLength(50);
    expect(first.next).toBeTruthy();
    const next = await j<Listing>(await boss.get(`${path}?mode=available&after=${first.next}`));
    expect(next.data).toHaveLength(3);
    expect(next.next).toBeNull();
    expect(new Set([...first.data, ...next.data].map((x) => x.id)).size).toBe(53);
  });

  it("按联系人本身的权限返回星标操作能力；改星标仍复用公司唯一主要联系人的规则", async () => {
    const boss = await as("a", "admin");
    const { who, id } = await ownOnly(boss, { contacts: { view: "all", create: false, edit: "own", delete: "none" } });
    const companyId = await record(boss, "companies", { name: "星标回归公司", ownerId: id });
    const existing = await record(boss, "contacts", { name: "原主要联系人", companyId, primary: true, email: "first@example.test" });
    const candidate = await record(boss, "contacts", { name: "可编辑联系人", companyId, ownerId: id, email: "second@example.test" });
    const opportunity = await record(boss, "opportunities", { name: "星标商机", companyId, ownerId: id });
    const path = `/v1/records/opportunities/${opportunity}/contacts?mode=available`;
    const people = async () => Object.fromEntries((await j<Listing>(await who.get(path))).data.map((row) => [row.id, row]));
    expect(await people()).toMatchObject({
      [existing]: { primary: true, canEditContact: false, email: "first@example.test" },
      [candidate]: { primary: false, canEditContact: true, email: "second@example.test" },
    });
    expect((await who.patch(`/v1/records/contacts/${candidate}`, { primary: true })).status).toBe(200);
    expect(await people()).toMatchObject({
      [existing]: { primary: false, canEditContact: false },
      [candidate]: { primary: true, canEditContact: true },
    });
  });

  it("另一公司、同租户但不可见的联系人与未获授编辑权限均按原权限规则拒绝或隐藏", async () => {
    const boss = await as("a", "admin");
    const other = await as("b", "admin");
    const { who, id } = await ownOnly(boss, { contacts: { view: "own", create: true, edit: "own", delete: "none" } });
    const account = await record(boss, "companies", { name: "本公司账户", ownerId: id });
    const otherAccount = await record(other, "companies", { name: "外公司账户" });
    const hidden = await record(boss, "contacts", { name: "隐藏联系人", companyId: account });
    const foreign = await record(other, "contacts", { name: "外公司联系人", companyId: otherAccount });
    const own = await record(who, "contacts", { name: "我自己的联系人", companyId: account });
    const opp = await record(who, "opportunities", { name: "自己的商机", companyId: account });
    const bossOpp = await record(boss, "opportunities", { name: "负责人的商机", companyId: account });
    const [{ id: roleId }] = await roles(boss);
    const path = `/v1/records/opportunities/${opp}/contacts`;
    expect((await other.get(path)).status).toBe(404);
    expect((await boss.post(path, { contactId: foreign, roleId })).status).toBe(404);
    expect((await boss.post(path, { contactId: hidden, roleId })).status).toBe(201);
    expect((await j<Listing>(await who.get(path))).data).toEqual([]);
    expect((await who.post(path, { contactId: hidden, roleId })).status).toBe(404);
    expect((await who.post(path, { contactId: own, roleId })).status).toBe(201);
    expect((await who.post(`/v1/records/opportunities/${bossOpp}/contacts`, { contactId: own, roleId })).status).toBe(404);
  });
});
