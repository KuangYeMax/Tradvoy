// 密码摘要（scrypt，Node 自带，不需要编译原生模块）和随机令牌。令牌只存 sha256 摘要。
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { hashGate } from "./limits.ts";

const N = 16384,
  R = 8,
  P = 1,
  LEN = 32;

function scryptAsync(pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return hashGate.run(() => new Promise((ok, fail) => scrypt(pw, salt, LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k)))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  // 账号不存在时也算一次，避免按耗时探测账号
  const parts = (stored ?? `scrypt$${N}$${R}$${P}$${"A".repeat(22)}$${"A".repeat(43)}`).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, salt, key] = parts;
  const got = await scryptAsync(pw, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p));
  const want = Buffer.from(key, "base64url");
  return stored !== null && want.length === got.length && timingSafeEqual(got, want);
}

export function newToken(prefix = ""): { token: string; hash: string } {
  const token = prefix + randomBytes(32).toString("base64url");
  return { token, hash: tokenHash(token) };
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
