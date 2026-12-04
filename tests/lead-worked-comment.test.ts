import { expect, it } from "vitest";
import { admin, as, j, ownOnly } from "./helpers.ts";

const path = "/v1/records/leads";
type Lead = { data: { id: string; statusId: string } };

it("两条并发评论只推进同公司可见的新线索一次，无通用编辑权限也能评论", async () => {
  const boss = await as("a", "admin");
  const other = await as("b", "admin");
  const { who, id: ownerId } = await ownOnly(boss, { leads: { view: "own", create: false, edit: "none", delete: "none" } });
  const options = (await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/options?set=leadStatus"))).data;
  const working = options.find((o) => o.key === "working")!.id;
  const nurturing = options.find((o) => o.key === "nurturing")!.id;
  const create = async (user: typeof boss, name: string, owner?: string) => {
    const res = await user.post(path, { name, ownerId: owner, source: "website" });
    expect(res.status, await res.clone().text()).toBe(201);
    return (await j<Lead>(res)).data;
  };
  const lead = await create(boss, "并发评论", ownerId);
  const hidden = await create(boss, "同公司不可见");
  const foreign = await create(other, "非本公司");
  const comment = (id: string, body: string) => who.post(path + "/" + id + "/comments", { body });
  expect((await who.patch(path + "/" + lead.id, { statusId: working })).status).toBe(403);
  const comments = await Promise.all([comment(lead.id, "第一次沟通"), comment(lead.id, "第二次沟通")]);
  expect(comments.map((r) => r.status)).toEqual([201, 201]);
  expect((await j<Lead>(await who.get(path + "/" + lead.id))).data.statusId).toBe(working);
  const events = await j<{ data: { action: string; changes: { statusId?: string[] } }[] }>(await who.get(path + "/" + lead.id + "/timeline"));
  expect(events.data.filter((e) => e.action === "record.update").map((e) => e.changes.statusId)).toEqual([[lead.statusId, working]]);
  expect((await comment(hidden.id, "不可见")).status).toBe(404);
  expect((await comment(foreign.id, "非本公司")).status).toBe(404);
  expect((await boss.patch(path + "/" + lead.id, { statusId: nurturing })).status).toBe(200);
  expect((await comment(lead.id, "保留培育中")).status).toBe(201);
  expect((await j<Lead>(await who.get(path + "/" + lead.id))).data.statusId).toBe(nurturing);
  const disabled = await create(boss, "跟进中未启用", ownerId);
  await admin((c) => c.query("UPDATE app.options SET archived_at=now() WHERE id=$1", [working]));
  try {
    expect((await comment(disabled.id, "评论仍保存")).status).toBe(201);
    expect((await j<Lead>(await who.get(path + "/" + disabled.id))).data.statusId).toBe(disabled.statusId);
  } finally {
    await admin((c) => c.query("UPDATE app.options SET archived_at=NULL WHERE id=$1", [working]));
  }
});
