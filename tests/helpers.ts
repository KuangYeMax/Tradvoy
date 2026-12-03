import { randomUUID } from "node:crypto";
// 测试工具：用真实数据库（tradvoy_test）和真实应用（app.request，不走网络）。
import type pg from "pg";
import { buildApp } from "../server/app.ts";
import { config } from "../server/config.ts";
import { adminClient, appPool, kyselyFor } from "../server/db/pool.ts";
import { DEMO_PASSWORD, ensureFixtures, type Fixture } from "../scripts/fixtures.ts";

export const pool = appPool(config.pg.testDatabase, 5);
export const db = kyselyFor(pool);
export const app = buildApp(db);

export async function admin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = adminClient(config.pg.testDatabase);
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

let cached: Fixture | undefined;
export async function fixtures(): Promise<Fixture> {
  cached ??= await admin((c) => ensureFixtures(c));
  return cached;
}

export type Client = {
  cookie: string;
  /** 身份相关请求头（Cookie + 绑定公司），自己拼 multipart 请求时用 */
  auth: Record<string, string>;
  get: (path: string) => Promise<Response>;
  post: (path: string, body?: unknown) => Promise<Response>;
  put: (path: string, body?: unknown) => Promise<Response>;
  patch: (path: string, body?: unknown) => Promise<Response>;
  del: (path: string) => Promise<Response>;
};

export function client(cookie = "", extra: Record<string, string> = {}): Client {
  const call =
    (method: string) =>
    async (path: string, body?: unknown): Promise<Response> =>
      app.request(path, {
        method,
        headers: { cookie, "content-type": "application/json", "accept-language": "zh-CN", ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
  const auth: Record<string, string> = { cookie, ...(extra["x-tenant-id"] ? { "x-tenant-id": extra["x-tenant-id"] } : {}) };
  return { cookie, auth, get: (p) => call("GET")(p), post: call("POST"), put: call("PUT"), patch: call("PATCH"), del: (p) => call("DELETE")(p) };
}

/** 拿到 Cookie 后像网页一样绑定当前公司（接受邀请等场景）。 */
export async function bound(cookie: string): Promise<Client> {
  const me = (await (await client(cookie).get("/v1/auth/me")).json()) as { tenant: { id: string } | null };
  return client(cookie, me.tenant ? { "x-tenant-id": me.tenant.id } : {});
}

export async function login(identifier: string, password = DEMO_PASSWORD): Promise<Client> {
  const res = await client().post("/v1/auth/login", { identifier, password });
  if (res.status !== 200) throw new Error(`登录失败 ${identifier}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  // 和网页一样带上绑定公司（X-Tenant-Id = 登录后的当前公司）
  const me = (await res.json()) as { tenant: { id: string } | null };
  return client(cookie, me.tenant ? { "x-tenant-id": me.tenant.id } : {});
}

export async function as(tenant: "a" | "b", role: "admin" | "sales-manager" | "sales-representative"): Promise<Client> {
  const f = await fixtures();
  return login(f.tenants[tenant].users[role].email);
}

export const j = async <T = Record<string, unknown>>(res: Response): Promise<T> => (await res.json()) as T;

/** 只看自己负责记录的成员（自定义角色，不动共享夹具）。 */
export async function ownOnly(boss: Client, extra: Record<string, unknown> = {}): Promise<{ who: Client; id: string }> {
  const own = { view: "own", create: true, edit: "own", delete: "none" };
  const tag = randomUUID().slice(0, 6);
  const role = await j<{ id: string }>(
    await boss.post("/v1/roles", {
      key: `own-${tag}`,
      name: `只看自己 ${tag}`,
      permissions: { pages: ["*"], objects: { leads: own, companies: own, opportunities: own, ...extra }, capabilities: [] },
    }),
  );
  const email = `own.${tag}@example.com`;
  const m = await j<{ userId: string }>(await boss.post("/v1/members", { name: "只看自己", email, password: "Own#20260", roleId: role.id }));
  return { who: await login(email, "Own#20260"), id: m.userId };
}
