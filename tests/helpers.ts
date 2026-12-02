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
  get: (path: string) => Promise<Response>;
  post: (path: string, body?: unknown) => Promise<Response>;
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
  return { cookie, get: (p) => call("GET")(p), post: call("POST"), patch: call("PATCH"), del: (p) => call("DELETE")(p) };
}

export async function login(identifier: string, password = DEMO_PASSWORD): Promise<Client> {
  const res = await client().post("/v1/auth/login", { identifier, password });
  if (res.status !== 200) throw new Error(`登录失败 ${identifier}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  return client(cookie);
}

export async function as(tenant: "a" | "b", role: "admin" | "sales-manager" | "sales-representative"): Promise<Client> {
  const f = await fixtures();
  return login(f.tenants[tenant].users[role].email);
}

export const j = async <T = Record<string, unknown>>(res: Response): Promise<T> => (await res.json()) as T;
