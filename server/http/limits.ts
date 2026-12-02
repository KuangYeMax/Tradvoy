// 资源上限（§2.3：2 核 2GB 上跑得住）：登录限流、并发闸门。都在进入昂贵处理（密码摘要、multipart 解析）之前生效。
// 登录额度用数据库共享计数（多实例一致）；并发闸门是单进程的（管的是本进程的 CPU / 内存）。
import { createHash } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { DB } from "../db/schema.ts";
import { AppError } from "./errors.ts";

/** 并发闸门：同时最多 limit 个，其余排队；排队也有上限，满了直接拒绝（不无限堆积）。 */
export class Gate {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(
    private readonly limit: number,
    private readonly maxQueue: number,
  ) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      if (this.queue.length >= this.maxQueue) throw new AppError("RATE_LIMITED");
      await new Promise<void>((ok) => this.queue.push(ok));
    } else this.active++;
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}

/** 登录额度：同一 IP 5 分钟 30 次、同一账号 15 分钟 10 次。每次登录在查账号、算摘要之前先占一次（数据库共享计数，多实例一致、并发不超额）；
 * 登录成功清零账号计数、退回 IP 那一次。和下面的 hashGate 是两回事：额度管“试了几次”，闸门管“同时算几个摘要”。 */
export const LOGIN_LIMITS = { ip: { max: 30, windowSecs: 5 * 60 }, account: { max: 10, windowSecs: 15 * 60 } };
const keyOf = (kind: string, v: string) => `${kind}:${createHash("sha256").update(v).digest("hex").slice(0, 40)}`;

export async function reserveLogin(db: Kysely<DB>, ip: string, account: string): Promise<{ ipKey: string; idKey: string }> {
  const ipKey = keyOf("ip", ip);
  const idKey = keyOf("id", account.toLowerCase());
  const { ip: a, account: b } = LOGIN_LIMITS;
  const wait = (
    await sql<{
      wait: number;
    }>`SELECT app.login_attempt_reserve(${[ipKey, idKey]}::text[], ${[a.max, b.max]}::int[], ${[a.windowSecs, b.windowSecs]}::int[]) AS wait`.execute(db)
  ).rows[0]!.wait;
  if (wait > 0) throw new AppError("RATE_LIMITED", {}, [{ path: "retryAfter", message: String(wait) }]);
  return { ipKey, idKey };
}

/** 后台清理过期的登录计数：每分钟一批，最多 1000 行（不在登录请求里做）。返回停止函数。 */
export function startLoginSweeper(db: Kysely<DB>, log: { warn: (o: object, m: string) => void }, everyMs = 60_000): () => void {
  const older = Math.max(LOGIN_LIMITS.ip.windowSecs, LOGIN_LIMITS.account.windowSecs) + 15 * 60;
  const tick = async () => {
    try {
      // 一次最多删 1000 行；删满了说明积压，接着删下一批（每批独立事务，不长时间占锁）
      for (let i = 0; i < 10; i++) {
        const n = (await sql<{ n: number }>`SELECT app.login_attempts_sweep(${older}, 1000) AS n`.execute(db)).rows[0]!.n;
        if (n < 1000) break;
      }
    } catch (e) {
      log.warn({ event: "login.sweep_failed", err: String(e) }, "清理登录计数失败，下一轮再试");
    }
  };
  const h = setInterval(() => void tick(), everyMs);
  h.unref();
  return () => clearInterval(h);
}

export async function releaseLogin(db: Kysely<DB>, keys: { ipKey: string; idKey: string }): Promise<void> {
  await sql`SELECT app.login_attempt_release(${keys.ipKey}, ${keys.idKey})`.execute(db);
}

/** 密码摘要（scrypt 每次约 16MB 内存、几十毫秒 CPU）：同时最多 4 个。 */
export const hashGate = new Gate(4, 200);
/** 上传：同时最多 2 个在解析 / 写盘（multipart 解析会把单个请求体读进内存，约 3 倍文件大小），单个请求体有上限，所以上传占用的内存有界。 */
export const uploadGate = new Gate(2, 20);
