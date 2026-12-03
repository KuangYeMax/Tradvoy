import { describe, expect, it } from "vitest";
import { admin, as, client, fixtures, j, login } from "./helpers.ts";

describe("登录与会话（A-01/A-04/A-08）", () => {
  it("用户名或邮箱都能登，错误密码同一提示", async () => {
    const f = await fixtures();
    const byEmail = await login(f.tenants.a.users.admin.email);
    expect((await j<{ user: { email: string } }>(await byEmail.get("/v1/auth/me"))).user.email).toBe(f.tenants.a.users.admin.email);
    await login("admin_a");
    const bad = await client().post("/v1/auth/login", { identifier: "admin_a", password: "wrong-password" });
    const nobody = await client().post("/v1/auth/login", { identifier: "nobody@x.com", password: "wrong-password" });
    expect(bad.status).toBe(401);
    expect((await j<{ error: { code: string; message: string } }>(bad)).error).toMatchObject({
      code: "AUTH_INVALID_CREDENTIALS",
      message: "用户名或密码不正确",
    });
    expect((await j<{ error: { code: string } }>(nobody)).error.code).toBe("AUTH_INVALID_CREDENTIALS");
  });

  it("没登录访问业务接口：401 + 中文提示", async () => {
    const res = await client().get("/v1/records/leads");
    expect(res.status).toBe(401);
    expect((await j<{ error: { message: string } }>(res)).error.message).toBe("请先登录");
  });

  it("退出后会话失效", async () => {
    const c = await as("a", "sales-representative");
    expect((await c.post("/v1/auth/logout")).status).toBe(200);
    expect((await c.get("/v1/auth/me")).status).toBe(401);
  });

  it("停用即退出且不能再登录（P-03）", async () => {
    const f = await fixtures();
    const boss = await as("b", "admin");
    const rep = await as("b", "sales-representative");
    const uid = f.tenants.b.users["sales-representative"].id;
    expect((await boss.patch(`/v1/members/${uid}`, { status: "disabled" })).status).toBe(200);
    expect((await rep.get("/v1/auth/me")).status).toBe(401);
    const again = await client().post("/v1/auth/login", { identifier: f.tenants.b.users["sales-representative"].email, password: "Tradvoy#2026" });
    expect((await j<{ error: { code: string } }>(again)).error.code).toBe("AUTH_NO_ACTIVE_COMPANY");
    expect((await boss.patch(`/v1/members/${uid}`, { status: "active" })).status).toBe(200);
  });

  it("改密码：旧密码不对被拒；改后其他设备登录失效，本设备保留", async () => {
    const f = await fixtures();
    const email = f.tenants.b.users["sales-manager"].email;
    const here = await login(email);
    const other = await login(email);
    expect((await here.post("/v1/auth/password", { currentPassword: "nope", newPassword: "NewPass#2026" })).status).toBe(400);
    expect((await here.post("/v1/auth/password", { currentPassword: "Tradvoy#2026", newPassword: "short" })).status).toBe(400);
    expect((await here.post("/v1/auth/password", { currentPassword: "Tradvoy#2026", newPassword: "NewPass#2026" })).status).toBe(200);
    expect((await other.get("/v1/auth/me")).status).toBe(401);
    expect((await here.get("/v1/auth/me")).status).toBe(200);
    await here.post("/v1/auth/password", { currentPassword: "NewPass#2026", newPassword: "Tradvoy#2026" });
  });

  it("个人 API 密钥：明文只给一次，可用 Bearer 调接口，吊销后失效（A-07）", async () => {
    const c = await as("a", "sales-manager");
    const created = await j<{ token: string; key: { id: string; last4: string } }>(await c.post("/v1/me/api-keys", { name: "同步脚本" }));
    expect(created.token.startsWith("tvk_")).toBe(true);
    const bearer = client("", { authorization: `Bearer ${created.token}` });
    expect((await bearer.get("/v1/records/leads")).status).toBe(200);
    const listed = await j<{ data: { last4: string }[] }>(await c.get("/v1/me/api-keys"));
    expect(JSON.stringify(listed)).not.toContain(created.token);
    expect((await c.del(`/v1/me/api-keys/${created.key.id}`)).status).toBe(200);
    expect((await bearer.get("/v1/records/leads")).status).toBe(401);
  });

  it("会话只存摘要：库里查不到明文令牌", async () => {
    const c = await as("a", "admin");
    const token = c.cookie.split("=")[1];
    const hits = await admin(async (x) => (await x.query("SELECT count(*)::int AS n FROM app.sessions WHERE token_hash = $1", [token])).rows[0].n);
    expect(hits).toBe(0);
  });
});
