// 线索转化独立压测：未命中/唯一/高匹配、三个合成权限会话，以及真实 PATCH/POST 混合负载。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { config } from "../server/config.ts";
import { DEMO_PASSWORD } from "../scripts/fixtures.ts";

const port = Number(process.env.TV_PERF_PORT ?? 8879);
const virtualUsers = Number(process.env.TV_PERF_CONN ?? 300);
const seconds = Number(process.env.TV_PERF_SECONDS ?? 30);
const apiPid = Number(process.env.TV_PERF_API_PID);
const output = process.env.TV_PERF_OUT;
assert(Number.isInteger(port) && port >= 1024 && port <= 65535);
assert(Number.isInteger(virtualUsers) && virtualUsers >= 3 && virtualUsers <= 300);
assert(Number.isInteger(seconds) && seconds >= 5 && seconds <= 300);
assert(output, "请指定临时结果文件 TV_PERF_OUT");
assert(
  Number.isInteger(apiPid) &&
    apiPid > 1 &&
    config.pg.database === "tradvoy_perf" &&
    (config.pg.host.startsWith("/") || ["127.0.0.1", "::1", "localhost"].includes(config.pg.host)) &&
    readFileSync("/proc/" + apiPid + "/environ", "utf8")
      .split("\0")
      .includes("TV_DB=tradvoy_perf"),
  "只能给本人可读的本地隔离 API 压测，API 必须使用 tradvoy_perf",
);
const origin = new URL("http://127.0.0.1:" + port);
const json = { origin: origin.origin, "content-type": "application/json" };
const tag = randomUUID().slice(0, 8);
const leadsPath = "/v1/records/leads";

async function req<T>(path: string, headers: Record<string, string> = {}, method = "GET", body?: object): Promise<T> {
  const response = await fetch(new URL(path, origin), {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    headers: body ? { ...headers, ...json } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  return (await response.json()) as T;
}
async function actor(user: string) {
  const response = await fetch(new URL("/v1/auth/login", origin), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    headers: json,
    body: JSON.stringify({ identifier: user, password: DEMO_PASSWORD }),
  });
  assert(response.ok, "合成账号登录失败");
  const { tenant } = (await response.json()) as { tenant: { id: string } };
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  const auth = { cookie, "x-tenant-id": tenant.id };
  const { data: leads } = await req<{ data: { id: string }[] }>(leadsPath + "?pageSize=24&scope=mine", auth);
  assert.equal(leads.length, 24, "需先生成独立压测数据");
  const total = await req<{ meta: { total: number } }>(leadsPath + "?pageSize=1", auth);
  const create = async (type: string, payload: object) => (await req<{ data: { id: string } }>("/v1/records/" + type, auth, "POST", payload)).data.id;
  return { user, tenantId: tenant.id, auth, leads, total: total.meta.total, create };
}

type Preview = { companies: { id: string }[]; contacts: { id: string }[] };
const preview = async (id: string, actorAuth: Record<string, string>) => req<Preview>(leadsPath + "/" + id + "/conversion-preview", actorAuth);
const actors = await Promise.all(["admin.a@tradvoy.local", "representative.a@tradvoy.local", "admin.b@tradvoy.local"].map(actor));
assert.equal(actors[0].tenantId, actors[1].tenantId);
assert.notEqual(actors[0].tenantId, actors[2].tenantId);
assert(actors[0].total >= 10_000 && actors[2].total >= 10_000);
for (const account of [actors[0], actors[2]]) {
  const name = "回头客合成公司 " + tag + " " + account.user;
  const email = tag + "." + account.user.replace("@", ".") + "@preview-test.example";
  const companyId = await account.create("companies", { name, source: "website" });
  const contactId = await account.create("contacts", { name: "回头客合成联系人", companyId, email, gender: "unknown" });
  const hit = await account.create("leads", { name: "回头客合成联系人", company: name, email, source: "website" });
  const wide = await account.create("leads", { name: "模糊匹配合成线索 " + tag, company: "压测客户", source: "website" });
  const exact = await preview(hit, account.auth);
  const broad = await preview(wide, account.auth);
  assert.deepEqual(
    exact.companies.map((record) => record.id),
    [companyId],
  );
  assert.deepEqual(
    exact.contacts.map((record) => record.id),
    [contactId],
  );
  assert.equal(broad.companies.length, 12);
  account.leads.push({ id: hit }, { id: wide });
}

const idle = () => Number(/^VmRSS:\s+(\d+) kB/m.exec(readFileSync("/proc/" + apiPid + "/status", "utf8"))?.[1]) / 1024;
const initial = idle();
assert(Number.isFinite(initial));
let peak = initial;
const sampler = setInterval(() => (peak = Math.max(peak, idle())), 200);
type Meter = { times: number[]; errors: number };
const meters = new Map<string, Meter>();

try {
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: virtualUsers }, (_, v) =>
      (async () => {
        const a = actors[v % actors.length];
        for (let round = 0; Date.now() < end; round++) {
          await new Promise<void>((resolve) => setTimeout(resolve, -Math.log(1 - Math.random()) * 1000));
          if (Date.now() >= end) break;
          const pattern = (v + round) % 20;
          const id = a.leads[(Math.floor(v / actors.length) + round) % a.leads.length].id;
          const kind = pattern === 0 ? "create" : pattern <= 2 ? "patch" : pattern <= 6 ? "list" : pattern <= 8 ? "detail" : "preview";
          const key = kind === "preview" ? kind + "/" + a.user : kind;
          const meter = meters.get(key) ?? { times: [], errors: 0 };
          meters.set(key, meter);
          const start = performance.now();
          try {
            if (kind === "preview") {
              const data = await preview(id, a.auth);
              assert(data.companies.length <= 12 && data.contacts.length <= 12);
            } else if (kind === "list") await req(leadsPath + "?page=" + (1 + (round % 10)) + "&scope=mine", a.auth);
            else if (kind === "detail") await req(leadsPath + "/" + id, a.auth);
            else if (kind === "patch") await req(leadsPath + "/" + id, a.auth, "PATCH", { city: "隔离压测 " + tag + " " + v + " " + round });
            else await a.create("leads", { name: "隔离压测 " + tag + " " + v + " " + round, source: "website" });
            meter.times.push(performance.now() - start);
          } catch {
            meter.errors++;
          }
        }
      })(),
    ),
  );
} finally {
  clearInterval(sampler);
}

const rows = Array.from(meters, ([op, { times, errors }]) => {
  times.sort((a, b) => a - b);
  return { op, success: times.length, errors, p95Ms: Math.round(times[Math.ceil(times.length * 0.95) - 1]) };
});
const writes = rows.filter(({ op }) => op === "patch" || op === "create").reduce((n, row) => n + row.success + row.errors, 0);
const attempts = rows.reduce((n, row) => n + row.success + row.errors, 0);
const writeRatio = attempts ? writes / attempts : 0;
const passed =
  actors.every(({ user }) => rows.some(({ op, success }) => op === "preview/" + user && success >= 10)) &&
  ["patch", "create", "list", "detail"].every((name) => rows.some(({ op, success }) => op === name && success > 0)) &&
  rows.every(({ errors, p95Ms }) => errors === 0 && p95Ms <= 200) &&
  writeRatio >= 0.12 &&
  writeRatio <= 0.18 &&
  initial <= 150 &&
  peak <= 500;
const evidence = { virtualUsers, seconds, actors: 3, tenants: 2, writeRatio, idleMiB: initial, peakMiB: peak, rows, passed, sharedCgroupVerified: false };
writeFileSync(output, JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence));
if (!passed) process.exitCode = 1;
