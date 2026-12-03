// 资源上限（PR #2 审查 5）：登录失败限流在算摘要之前拦截；请求体上限在解析之前；闸门内存有界。
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Gate } from "../server/http/limits.ts";
import { admin, app, as, client, db, j } from "./helpers.ts";

// 测试请求共用一个来源，逐例清理测试库计数，让账号额度测试不受其他用例的 IP 额度影响。
const clearAttempts = () => admin((c) => c.query("DELETE FROM app.login_attempts"));
beforeEach(clearAttempts);
afterAll(clearAttempts);

describe("闸门（单元）", () => {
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

/** 新建一个只给本文件用的账号（计数是共享的，不碰夹具账号）。 */
async function freshAccount(): Promise<string> {
  const boss = await as("b", "admin");
  const roles = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
  const email = `limit.${randomUUID().slice(0, 8)}@example.com`;
  await boss.post("/v1/members", { name: "限流", email, password: "Tradvoy#2026", roleId: roles.data.find((r) => r.key === "sales-representative")!.id });
  return email;
}

describe("登录额度（数据库共享计数）", () => {
  it("同一账号连续输错 10 次后，第 11 次即使密码对也先被拒（不再算摘要）", async () => {
    const email = await freshAccount();
    for (let i = 0; i < 10; i++) expect((await client().post("/v1/auth/login", { identifier: email, password: "wrong-password" })).status).toBe(401);
    const res = await client().post("/v1/auth/login", { identifier: email.toUpperCase(), password: "Tradvoy#2026" });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("RATE_LIMITED");
  });

  it("并发 15 个错误登录：恰好 10 个进入密码校验（401），5 个被额度拒绝（429）——额度和摘要并发闸门分开", async () => {
    const email = await freshAccount();
    const res = await Promise.all(Array.from({ length: 15 }, () => client().post("/v1/auth/login", { identifier: email, password: "wrong-password" })));
    const codes = res.map((r) => r.status).sort();
    expect(codes.filter((x) => x === 401)).toHaveLength(10);
    expect(codes.filter((x) => x === 429)).toHaveLength(5);
  });

  it("占额度是原子的：并发 20 次只放行上限那么多；登录成功退回额度", async () => {
    const key = `test:${randomUUID()}`;
    const waits = await Promise.all(
      Array.from(
        { length: 20 },
        async () => (await sql<{ w: number }>`SELECT app.login_attempt_reserve(${[key]}::text[], ${[3]}::int[], ${[60]}::int[]) AS w`.execute(db)).rows[0]!.w,
      ),
    );
    expect(waits.filter((w) => w === 0)).toHaveLength(3);
    expect(waits.filter((w) => w > 0 && w <= 60)).toHaveLength(17);
    // 成功登录不占账号额度：连续 12 次正确登录都成功
    const email = await freshAccount();
    for (let i = 0; i < 12; i++) expect((await client().post("/v1/auth/login", { identifier: email, password: "Tradvoy#2026" })).status).toBe(200);
    // 应用账号直接读写计数表被拒
    await expect(sql`SELECT * FROM app.login_attempts`.execute(db)).rejects.toThrow();
  });
});

describe("登录计数后台清理（不在请求路径）", () => {
  it("按 window_start 索引分批删（每批有上限），并发清理不重复不阻塞，没过期的不动；登录时不再清理", async () => {
    await admin(async (c) => {
      await c.query("DELETE FROM app.login_attempts");
      await c.query("INSERT INTO app.login_attempts (key, window_start, n) SELECT 'old:' || g, now() - interval '2 hours', 1 FROM generate_series(1, 2500) g");
      await c.query("INSERT INTO app.login_attempts (key, window_start, n) SELECT 'new:' || g, now(), 1 FROM generate_series(1, 10) g");
      await c.query("ANALYZE app.login_attempts");
    });
    const sweep = async () => (await sql<{ n: number }>`SELECT app.login_attempts_sweep(${3600}, ${1000}) AS n`.execute(db)).rows[0]!.n;
    const [a, b] = await Promise.all([sweep(), sweep()]); // 两个实例同时清
    expect(a).toBeLessThanOrEqual(1000);
    expect(b).toBeLessThanOrEqual(1000);
    let total = a + b;
    for (let n = await sweep(); n > 0; n = await sweep()) total += n;
    expect(total).toBe(2500);
    const left = await admin((c) => c.query<{ k: string }>("SELECT left(key, 4) AS k FROM app.login_attempts"));
    expect(left.rows.every((r) => r.k === "new:")).toBe(true);
    expect(left.rows).toHaveLength(10);
    // 计划走时间索引，不扫全表（默认规划参数；表里还有大量未过期的计数时也一样）
    const plan = await admin(async (c) => {
      await c.query("INSERT INTO app.login_attempts (key, window_start, n) SELECT 'live:' || g, now(), 1 FROM generate_series(1, 20000) g");
      await c.query("ANALYZE app.login_attempts");
      return (
        await c.query(
          "EXPLAIN SELECT key FROM app.login_attempts WHERE window_start < now() - interval '1 hour' ORDER BY window_start LIMIT 1000 FOR UPDATE SKIP LOCKED",
        )
      ).rows
        .map((r) => Object.values(r)[0])
        .join("\n");
    });
    expect(plan).toMatch(/login_attempts_window/);
    await admin((c) => c.query("DELETE FROM app.login_attempts WHERE key LIKE 'live:%'"));
    // 请求路径里的占额度函数不再含清理语句
    const src = await admin((c) => c.query<{ s: string }>("SELECT prosrc AS s FROM pg_proc WHERE proname = 'login_attempt_reserve'"));
    expect(src.rows[0]!.s).not.toMatch(/DELETE/i);
    // 参数越界拒绝（不允许一次删太多、也不允许删还在窗口里的）
    await expect(sql`SELECT app.login_attempts_sweep(${60}, ${1000})`.execute(db)).rejects.toThrow();
    await expect(sql`SELECT app.login_attempts_sweep(${3600}, ${100000})`.execute(db)).rejects.toThrow();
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
