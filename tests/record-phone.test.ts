import { expect, it } from "vitest";
import { normalizePhone } from "../shared/phone.ts";
import { as, j } from "./helpers.ts";

// 从锁版原版的 pure function 用虚构数据实际回放取得，不依赖在线客户数据。
const fixtures = [
  ["+86 138 0000 0000", "13800000000"],
  ["0086 010 12345678", "010-12345678"],
  ["0571 (8888) 8888 转 801", "0571-88888888-801"],
  ["+1 (202) 555-0100 ext 234", "+12025550100-234"],
  ["400 800 0000", "4008000000"],
  ["WhatsApp only", "WhatsApp only"],
  ["0086 571 8888 8888", "0571-88888888"],
  ["  +44 (20) 7946 0958  ", "+442079460958"],
  ["123", "123"],
  ["0123-4567890-12", "0123-4567890-12"],
] as const;
type PhoneRecord = { id: string; phone: string | null };

it.each(fixtures)("原版号码规则：%s", (typed, saved) => {
  expect(normalizePhone(typed)).toBe(saved);
  expect(normalizePhone(saved)).toBe(saved);
});

it("线索与联系人写入采用同一规则；单条、批量、审计与租户隔离一起验证", async () => {
  const owner = await as("a", "admin");
  const other = await as("b", "admin");
  const company = await owner.post("/v1/records/companies", { name: "电话测试公司", source: "website" });
  expect(company.status).toBe(201);
  const { id: companyId } = (await j<{ data: { id: string } }>(company)).data;
  for (const object of ["leads", "contacts"] as const) {
    const base = `/v1/records/${object}`;
    const extra = object === "contacts" ? { companyId, gender: "unknown" } : {};
    const created = await owner.post(base, { name: "电话号码夹具", phone: fixtures[0][0], source: "website", ...extra });
    expect(created.status).toBe(201);
    const row = (await j<{ data: PhoneRecord }>(created)).data;
    expect(row.phone).toBe(fixtures[0][1]);
    const url = base + "/" + row.id;
    expect((await other.patch(url, { phone: fixtures[1][0] })).status).toBe(404);
    const edited = await owner.patch(url, { phone: fixtures[2][0] });
    expect(edited.status).toBe(200);
    expect((await j<{ data: PhoneRecord }>(edited)).data.phone).toBe(fixtures[2][1]);
    const bulk = await owner.post(base + "/bulk", { action: "update", ids: [row.id], patch: { phone: fixtures[3][0] } });
    expect(bulk.status).toBe(200);
    const get = async () => (await j<{ data: PhoneRecord }>(await owner.get(url))).data.phone;
    expect(await get()).toBe(fixtures[3][1]);
    const history = await j<{ data: { changes: Record<string, unknown> }[] }>(await owner.get(url + "/timeline"));
    expect(history.data.some((e) => JSON.stringify(e.changes.phone) === JSON.stringify([fixtures[2][1], fixtures[3][1]]))).toBe(true);
    expect((await owner.patch(url, { phone: "  " })).status).toBe(200);
    expect(await get()).toBeNull();
  }
});
