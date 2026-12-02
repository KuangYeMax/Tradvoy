// 请求方的浏览器和 IP（只用于「登录过的设备」）。IP 默认取 TCP 对端；TV_TRUST_PROXY=1 时取 X-Forwarded-For 第一个。
import { getConnInfo } from "@hono/node-server/conninfo";
import { isIP } from "node:net";
import type { Context } from "hono";
import { config } from "../config.ts";

export function clientMeta(c: Context): { userAgent: string | null; ip: string | null } {
  const userAgent = c.req.header("user-agent")?.slice(0, 400) ?? null;
  let ip: string | undefined;
  if (config.trustProxy) ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (!ip) {
    try {
      ip = getConnInfo(c).remote.address;
    } catch {
      ip = undefined; // 测试里用 app.request 直接调，没有 TCP 连接
    }
  }
  ip = ip?.replace(/^::ffff:/, "");
  return { userAgent, ip: ip && isIP(ip) ? ip : null };
}
