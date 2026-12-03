// 邀请令牌始终放在 URL 片段，不进入 HTTP 请求、查询参数或持久存储。
export function inviteFragment(hash: string): string {
  return /^#[A-Za-z0-9_-]{43}$/.test(hash) ? hash : "";
}

export function afterLogin(next: string | null, hash: string): string {
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\") || Array.from(next).some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127))
    return "/";
  return next === "/invite" ? `/invite${inviteFragment(hash)}` : next.split("#")[0]!;
}
