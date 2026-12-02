// 附件和关联名称继承目标记录的权限（PR #2 审查 3）：RLS 只管公司隔离，公司内按角色范围再裁剪。
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { app, as, j, login, type Client } from "./helpers.ts";

/** 只看自己负责记录的成员（自定义角色，不动共享夹具）。 */
async function ownOnly(boss: Client): Promise<{ who: Client; id: string }> {
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const tag = randomUUID().slice(0, 6);
  const role = await j<{ id: string }>(
    await boss.post("/v1/roles", {
      key: `own-${tag}`,
      name: `只看自己 ${tag}`,
      permissions: { pages: ["*"], objects: { leads: own, companies: own, opportunities: own }, capabilities: [] },
    }),
  );
  const email = `own.${tag}@example.com`;
  const m = await j<{ userId: string }>(await boss.post("/v1/members", { name: "只看自己", email, password: "Own#20260", roleId: role.id }));
  return { who: await login(email, "Own#20260"), id: m.userId };
}

type Created = { data: { id: string } };
const upload = (who: Client, object: string, recordId?: string, size = 16) => {
  const fd = new FormData();
  fd.set("object", object);
  if (recordId) fd.set("recordId", recordId);
  fd.set("file", new File([new Uint8Array(size)], "报价单.pdf", { type: "application/pdf" }));
  return app.request("/v1/attachments", { method: "POST", headers: { cookie: who.cookie }, body: fd });
};

describe("附件权限", () => {
  it("只能看自己负责记录的销售：别人记录的附件既传不上也下不了", async () => {
    const boss = await as("a", "admin");
    const { who: rep } = await ownOnly(boss);
    const lead = await j<Created>(await boss.post("/v1/records/leads", { name: "老板的线索", source: "exhibition" }));
    expect((await upload(rep, "leads", lead.data.id)).status).toBe(404);
    const att = await upload(boss, "leads", lead.data.id);
    expect(att.status).toBe(201);
    const id = (await j<Created>(att)).data.id;
    expect((await rep.get(`/v1/attachments/${id}/download`)).status).toBe(404);
    const ok = await boss.get(`/v1/attachments/${id}/download`);
    expect(ok.status).toBe(200);
    expect((await ok.arrayBuffer()).byteLength).toBe(16);
  });

  it("目标记录不存在、没指定记录、非管理员传 Logo 都拒绝", async () => {
    const boss = await as("a", "admin");
    const rep = await as("a", "sales-representative");
    expect((await upload(boss, "leads", "00000000-0000-0000-0000-000000000000")).status).toBe(404);
    expect((await upload(boss, "leads")).status).toBe(400);
    expect((await upload(rep, "tenant-logo")).status).toBe(403);
    expect((await upload(boss, "comments", "00000000-0000-0000-0000-000000000000")).status).toBe(404);
  });
});

describe("关联名称按目标对象的可见范围", () => {
  it("销售负责的商机挂在别人的公司上：销售看不到公司名，管理员看得到", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id: repId } = await ownOnly(boss);
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "老板的大客户", source: "website" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", {
        name: "转给销售的商机",
        companyId: co.data.id,
        source: "website",
        ownerId: repId,
      }),
    );
    type Labeled = { data: { companyId: string | null }; labels: { records: Record<string, string> } };
    const mine = await j<Labeled>(await rep.get(`/v1/records/opportunities/${opp.data.id}`));
    expect(mine.labels.records[co.data.id]).toBeUndefined();
    expect(mine.data.companyId).toBeNull();
    const all = await j<Labeled>(await boss.get(`/v1/records/opportunities/${opp.data.id}`));
    expect(all.labels.records[co.data.id]).toBe("老板的大客户");
    expect(all.data.companyId).toBe(co.data.id);
    // 列表同样不露引用
    const list = await j<{ data: { id: string; companyId: string | null }[]; labels: { records: Record<string, string> } }>(
      await rep.get(`/v1/records/opportunities?pageSize=100`),
    );
    expect(list.data.find((r) => r.id === opp.data.id)?.companyId).toBeNull();
    expect(list.labels.records[co.data.id]).toBeUndefined();
    // 按公司分组：看不到的公司并进「空」组
    const g = await j<{ data: { value: string | null; count: number }[]; labels: { records: Record<string, string> } }>(
      await rep.get(`/v1/records/opportunities/groups?by=companyId`),
    );
    expect(g.data.some((r) => r.value === co.data.id)).toBe(false);
    expect(g.data.find((r) => r.value === null)?.count).toBeGreaterThanOrEqual(1);
    const bg = await j<{ data: { value: string | null }[]; labels: { records: Record<string, string> } }>(
      await boss.get(`/v1/records/opportunities/groups?by=companyId`),
    );
    expect(bg.labels.records[co.data.id]).toBe("老板的大客户");
  });
});

describe("附件流式上传", () => {
  it("字段排在文件后面直接拒绝；Logo 超过 2MB 边收边拒，不留半截文件", async () => {
    const boss = await as("a", "admin");
    const lead = await j<Created>(await boss.post("/v1/records/leads", { name: "流式上传", source: "exhibition" }));
    const late = new FormData();
    late.set("file", new File([new Uint8Array(8)], "a.txt"));
    late.set("object", "leads");
    late.set("recordId", lead.data.id);
    expect((await app.request("/v1/attachments", { method: "POST", headers: { cookie: boss.cookie }, body: late })).status).toBe(400);
    const logo = new FormData();
    logo.set("object", "tenant-logo");
    logo.set("file", new File([new Uint8Array(3 * 1024 * 1024)], "logo.png", { type: "image/png" }));
    const r = await app.request("/v1/attachments", { method: "POST", headers: { cookie: boss.cookie }, body: logo });
    expect(r.status).toBe(413);
  });
});
