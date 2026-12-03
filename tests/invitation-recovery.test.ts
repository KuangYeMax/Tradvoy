import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { as, bound, client, fixtures, j, login, type Client } from "./helpers.ts";

const password = "RecoveryTest#2026";
const tokenOf = (link: string) => link.split("/invite#")[1];
const acceptPath = "/v1/public/invitations/accept";
const peekPath = "/v1/public/invitations/peek";

async function role(boss: Client) {
  const { data } = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
  return data.find((r) => r.key === "sales-representative")!.id;
}

async function invite(boss: Client, email: string) {
  const res = await boss.post("/v1/invitations", { email, roleId: await role(boss) });
  expect(res.status).toBe(201);
  return tokenOf((await j<{ link: string }>(res)).link);
}

async function withoutCompany() {
  const b = await as("b", "admin");
  const email = `recovery-${randomUUID()}@example.test`;
  const res = await b.post("/v1/members", { email, name: "原有账号", roleId: await role(b), password });
  expect(res.status).toBe(201);
  const { userId } = await j<{ userId: string }>(res);
  expect((await b.del(`/v1/members/${userId}`)).status).toBe(200);
  return { email, userId };
}

it("无活跃公司的原账号凭原密码加入受邀公司，保留用户身份并立即登录", async () => {
  const { email, userId } = await withoutCompany();
  const a = await as("a", "admin");
  const token = await invite(a, email);
  const preview = await j(await client().post(peekPath, { token }));
  expect(preview).toMatchObject({ hasAccount: true, requiresExistingPassword: true });
  expect(preview).not.toHaveProperty("passwordHash");
  const wrong = await client().post(acceptPath, { token, password: "NotTheOriginal#2026" });
  expect(wrong.status).toBe(400);
  expect(await j(wrong)).toMatchObject({ error: { code: "AUTH_WRONG_PASSWORD" } });
  expect(wrong.headers.get("set-cookie")).toBeNull();
  expect((await client().post(peekPath, { token })).status).toBe(200);

  const response = await client("", { "user-agent": "Tradvoy Invitation Fixture" }).post(acceptPath, { token, password });
  expect(response.status).toBe(200);
  const tenantId = (await fixtures()).tenants.a.id;
  expect(await j(response)).toEqual({ tenantId });
  const recovered = await bound(response.headers.get("set-cookie")!.split(";")[0]!);
  const me = await recovered.get("/v1/auth/me");
  expect(await j(me)).toMatchObject({
    tenant: { id: tenantId },
    tenants: [{ id: tenantId }],
    user: { id: userId, name: "原有账号" },
  });
  const devices = await j<{ data: { current: boolean; userAgent: string | null }[] }>(await recovered.get("/v1/me/sessions"));
  expect(devices.data.find((device) => device.current)?.userAgent).toBe("Tradvoy Invitation Fixture");
  expect((await (await login(email, password)).get("/v1/auth/me")).status).toBe(200);
  expect((await client().post(peekPath, { token })).status).toBe(410);
});

it("无活跃公司的原账号恢复沿用账号登录失败额度，邀请不消耗", async () => {
  const { email } = await withoutCompany();
  const a = await as("a", "admin");
  const token = await invite(a, email);
  for (let i = 0; i < 10; i++) {
    const res = await client().post(acceptPath, { token, password: "WrongPass#2026" });
    expect(res.status).toBe(400);
  }
  const blocked = await client().post(acceptPath, { token, password });
  expect(blocked.status).toBe(429);
  expect((await client().post(peekPath, { token })).status).toBe(200);
});

it("同一公司成功加入后，其他未处理邀请退出待处理列表，其他公司的邀请保留", async () => {
  const { email } = await withoutCompany();
  const a = await as("a", "admin");
  const b = await as("b", "admin");
  const [first, redundant, independent] = await Promise.all([invite(a, email), invite(a, email), invite(b, email)]);
  const res = await client().post(acceptPath, { token: first, password });
  expect(res.status).toBe(200);
  expect((await client().post(peekPath, { token: redundant })).status).toBe(410);
  const other = await client().post(peekPath, { token: independent });
  expect(other.status).toBe(200);
  expect(await j(other)).toMatchObject({ hasAccount: true, requiresExistingPassword: false });
});

it("公司暂停时不接受原账号邀请；恢复后原邀请仍有效", async () => {
  const { email } = await withoutCompany();
  const platform = await login((await fixtures()).platformAdmin.email);
  const opened = await platform.post("/v1/platform/tenants", { name: "恢复邀请目标公司", adminEmail: "recovery-target-admin@example.test" });
  expect(opened.status).toBe(201);
  const { id, link } = await j<{ id: string; link: string }>(opened);
  const first = await client().post(acceptPath, { token: tokenOf(link), name: "新公司管理员", password });
  expect(first.status).toBe(200);
  const a = await bound(first.headers.get("set-cookie")!.split(";")[0]);
  const token = await invite(a, email);
  const change = (status: "disabled" | "active") => platform.post(`/v1/platform/tenants/${id}/status`, { status });
  expect((await change("disabled")).status).toBe(200);
  const suspended = await client().post(acceptPath, { token, password });
  expect(suspended.status).toBe(410);
  expect(suspended.headers.get("set-cookie")).toBeNull();
  expect((await change("active")).status).toBe(200);
  expect((await client().post(acceptPath, { token, password })).status).toBe(200);
});
