// 资源上限（PR #2 审查 5）：登录失败限流在算摘要之前拦截；请求体上限在解析之前；闸门内存有界。
import { describe, expect, it } from "vitest";
import { Gate, RateLimiter } from "../server/http/limits.ts";
import { app, as, client, fixtures, j } from "./helpers.ts";

describe("限流与闸门（单元）", () => {
  it("失败到上限后拒绝，窗口过去恢复；键数有上限", () => {
    const r = new RateLimiter(2, 1000, 3);
    r.fail("a", 0);
    r.fail("a", 0);
    expect(() => r.check("a", 10)).toThrow(/RATE_LIMITED/);
    expect(() => r.check("a", 1001)).not.toThrow();
    for (const k of ["b", "c", "d", "e"]) r.fail(k, 0);
    expect((r as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(3);
  });

  it("闸门同时最多 N 个，排队满了直接拒绝", async () => {
    const g = new Gate(1, 1);
    let release!: () => void;
    const first = g.run(() => new Promise<void>((ok) => (release = ok)));
    const second = g.run(async () => "second");
    await expect(g.run(async () => "third")).rejects.toThrow(/RATE_LIMITED/);
    release();
    await first;
    expect(await second).toBe("second");
  });
});

describe("登录限流（接口）", () => {
  it("同一账号连续输错 10 次后，第 11 次即使密码对也先被拒（不再算摘要）", async () => {
    const f = await fixtures();
    const email = f.tenants.b.users["sales-manager"].email;
    for (let i = 0; i < 10; i++) expect((await client().post("/v1/auth/login", { identifier: email, password: "wrong-password" })).status).toBe(401);
    const res = await client().post("/v1/auth/login", { identifier: email.toUpperCase(), password: "Tradvoy#2026" });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("RATE_LIMITED");
  });
});

describe("请求体上限", () => {
  it("普通接口超过 1MB、上传超过 20MB 都在解析前拒绝（只看 Content-Length 就够）", async () => {
    const boss = await as("a", "admin");
    const big = JSON.stringify({ name: "x".repeat(1100 * 1024), source: "ai" });
    const r1 = await boss.post("/v1/records/leads", JSON.parse(big));
    expect(r1.status).toBe(413);
    expect((await j<{ error: { code: string } }>(r1)).error.code).toBe("PAYLOAD_TOO_LARGE");
    const r2 = await app.request("/v1/attachments", {
      method: "POST",
      headers: { cookie: boss.cookie, "content-type": "multipart/form-data; boundary=x", "content-length": String(21 * 1024 * 1024) },
      body: "--x--",
    });
    expect(r2.status).toBe(413);
    expect((await j<{ error: { code: string } }>(r2)).error.code).toBe("FILE_TOO_LARGE");
  });
});
