import { expect, it } from "vitest";
import { admin, as, j, ownOnly } from "./helpers.ts";

const path = "/v1/records/leads";
type Candidate = { id: string; name: string; company: string | null; matched: string[] };

it("仅返回本人可读的本公司开放候选，标全四种理由且不返回匹配字段原值", async () => {
  const a = await as("a", "admin");
  const b = await as("b", "admin");
  const { who, id: ownerId } = await ownOnly(a);
  const create = async (actor: typeof a, fields: Record<string, string | undefined>) => {
    const reply = await actor.post(path, { source: "website", ...fields });
    expect(reply.status, await reply.clone().text()).toBe(201);
    return (await j<{ data: { id: string } }>(reply)).data.id;
  };
  const base = {
    name: "案·例 某甲",
    company: "山石工贸股份有限公司",
    email: "match@example.test",
    phone: "+1 202 555 0186",
    linkedin: "https://cn.linkedin.com/in/%61bc/details/?x=1",
    ownerId,
  };
  const source = await create(a, base);
  const candidateFields = {
    ...base,
    name: "案例某甲",
    company: "山石工贸",
    email: "MATCH@example.test",
    phone: "5550186",
    linkedin: "https://linkedin.com/pub/Abc/?trk=foo",
  };
  const equal = await create(a, candidateFields);
  const externalFields = { ...candidateFields, ownerId: undefined };
  const invisible = await create(a, { ...externalFields, name: "不在查看范围" });
  const cross = await create(b, { ...externalFields, name: "别家公司" });
  const decoy = await create(a, { ownerId, name: "无关线索", phone: "550186", linkedin: "https://linkedin.example/in/abc" });
  const read = async (actor: typeof a, lead: string) => {
    const reply = await actor.get(path + "/" + lead + "?includeDuplicates=true");
    expect(reply.status, await reply.clone().text()).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    return (await j<{ duplicates: Candidate[] }>(reply)).duplicates;
  };
  const detail = await who.get(path + "/" + source);
  expect(detail.status).toBe(200);
  expect(await detail.json()).not.toHaveProperty("duplicates");
  expect((await who.get(path + "/" + source + "?includeDuplicates=wrong")).status).toBe(400);
  expect(await read(who, source)).toEqual([{ id: equal, name: "案例某甲", company: "山石工贸", matched: ["email", "phone", "linkedin", "person"] }]);
  expect((await read(who, equal)).map((row) => row.id)).toEqual([source]);
  expect(await read(who, decoy)).toEqual([]);
  for (const url of [path + "/" + source, path + "?q=案"]) {
    const reply = await who.get(url);
    expect(reply.status).toBe(200);
    expect(await reply.text()).not.toMatch(/duplicate(?:Email|Phone|Linkedin|Person|Company)Key/);
  }
  expect((await who.get(path + "/" + invisible + "?includeDuplicates=true")).status).toBe(404);
  expect((await a.get(path + "/" + cross + "?includeDuplicates=true")).status).toBe(404);
  expect((await a.del(path + "/" + equal)).status).toBe(200);
  expect(await read(who, source)).toEqual([]);
  expect((await a.patch(path + "/" + decoy, { email: base.email })).status).toBe(200);
  expect((await read(who, source)).map((row) => row.matched)).toEqual([["email"]]);
});

it("最多五条，排除无效与已转化线索，同一个候选只列一次", async () => {
  const a = await as("a", "admin");
  const create = async (name: string) => {
    const reply = await a.post(path, { name, source: "website", email: "bounded@example.test", phone: "2025550192" });
    expect(reply.status, await reply.clone().text()).toBe(201);
    return (await j<{ data: { id: string } }>(reply)).data.id;
  };
  const status = await j<{ data: { id: string; key: string }[] }>(await a.get("/v1/options?set=leadStatus"));
  const reason = await j<{ data: { id: string }[] }>(await a.get("/v1/options?set=invalidReason"));
  const root = await create("候选上限根");
  const closed = await create("无效线索");
  const converted = await create("已转化线索");
  const invalidId = status.data.find((o) => o.key === "invalid")!.id;
  const convertedId = status.data.find((o) => o.key === "converted")!.id;
  expect((await a.patch(path + "/" + closed, { statusId: invalidId, invalidReasonId: reason.data[0]!.id })).status).toBe(200);
  await admin((db) => db.query("UPDATE app.leads SET status_id=$1, converted_at=now() WHERE id=$2", [convertedId, converted]));
  const ids = [];
  for (let i = 0; i < 7; i++) ids.push(await create("候选匹配 " + i));
  const read = async (id: string) => (await j<{ duplicates: Candidate[] }>(await a.get(path + "/" + id + "?includeDuplicates=true"))).duplicates;
  const result = await read(root);
  expect(result.map((row) => row.id)).toEqual(ids.slice(0, 5));
  expect(result.every((row) => row.matched.join(",") === "email,phone")).toBe(true);
  expect(await read(closed)).toEqual([]);
  expect(await read(converted)).toEqual([]);
});
