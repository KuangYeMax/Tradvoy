// 资源上限（§2.3：2 核 2GB 上跑得住）：登录限流、并发闸门。都在进入昂贵处理（密码摘要、multipart 解析）之前生效。
// 单进程内存实现；多实例部署时换成共享存储（见 PR 待确认）。
import { AppError } from "./errors.ts";

/** 失败次数的固定窗口计数：check 在昂贵处理前拦截，fail 记一次失败，成功后 reset。键数有上限，内存有界。 */
export class RateLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly maxKeys = 50_000,
  ) {}

  /** 窗口内失败次数已到上限就抛 RATE_LIMITED（details 带 retryAfter 秒数）。 */
  check(key: string, now = Date.now()): void {
    const h = this.hits.get(key);
    if (h && h.reset > now && h.n >= this.max)
      throw new AppError("RATE_LIMITED", {}, [{ path: "retryAfter", message: String(Math.ceil((h.reset - now) / 1000)) }]);
  }

  fail(key: string, now = Date.now()): void {
    let h = this.hits.get(key);
    if (!h || h.reset <= now) {
      if (!h && this.hits.size >= this.maxKeys) this.sweep(now);
      h = { n: 0, reset: now + this.windowMs };
      this.hits.set(key, h);
    }
    h.n++;
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  private sweep(now: number): void {
    for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    while (this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
  }
}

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

/** 登录失败：同一 IP 5 分钟 30 次、同一账号 15 分钟 10 次，到了就先拒绝、不再算摘要（登录成功清零账号计数）。 */
export const loginByIp = new RateLimiter(30, 5 * 60_000);
export const loginById = new RateLimiter(10, 15 * 60_000);
/** 密码摘要（scrypt 每次约 16MB 内存、几十毫秒 CPU）：同时最多 4 个。 */
export const hashGate = new Gate(4, 200);
/** 上传：同时最多 2 个在解析 / 写盘（multipart 解析会把单个请求体读进内存，约 3 倍文件大小），单个请求体有上限，所以上传占用的内存有界。 */
export const uploadGate = new Gate(2, 20);
