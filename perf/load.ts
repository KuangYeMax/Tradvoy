// pnpm perf:load：起一个真实服务进程（连 tradvoy_perf），用 autocannon 300 个连接打主要列表 / 筛选 / 详情接口，
// 同时按 200ms 采样服务进程 RSS。每个场景跑两遍：
//   在线用户：300 个虚拟用户各自循环「思考（指数分布，平均 1 秒）→ 发请求 → 等响应」，到达时间错开、不齐步，
//            相当于 300 人同时在线且每人每秒点一次（比真实使用密得多）——按 §2.3 指标判定；
//   饱和：300 个连接不停发（没有思考时间），测吞吐上限，只记录不判定延迟。
// 结果写 docs/perf/load.md，在线用户档任何一项超指标、或任何一档出现非 2xx，退出码 1。
// 先跑 pnpm perf:seed。
// 整机限额复测（§2.3 2 核 2GB）：TV_PERF_CPUS=0,1 把服务进程钉在这两个核上（压测端另外 taskset 到别的核），
// TV_PERF_HEAP_MB 限 Node 堆，TV_PERF_PG_PID=<postmaster 进程号> 同时采样该数据库实例所有进程的 PSS，
// 服务 + 数据库合计按 TV_PERF_BOX_MB（默认 2048）判定；TV_PERF_OUT 改结果文件（默认 docs/perf/load.md）。
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import autocannon from "autocannon";
import { config } from "../server/config.ts";

const PORT = Number(process.env.TV_PERF_PORT ?? 8817);
const BASE = `http://127.0.0.1:${PORT}`;
const CONNECTIONS = Number(process.env.TV_PERF_CONN ?? 300);
const DURATION = Number(process.env.TV_PERF_SECONDS ?? 15);
const LIMITS = { p95Ms: 200, idleMb: 150, peakMb: 500, boxMb: Number(process.env.TV_PERF_BOX_MB ?? 2048) };
const CPUS = process.env.TV_PERF_CPUS;
const HEAP = process.env.TV_PERF_HEAP_MB;
const PG_PID = process.env.TV_PERF_PG_PID ? Number(process.env.TV_PERF_PG_PID) : undefined;
const OUT = process.env.TV_PERF_OUT ?? "docs/perf/load.md";
const nodeArgs = [...(HEAP ? [`--max-old-space-size=${HEAP}`] : []), "--import", "tsx", "server/main.ts"];

// taskset 用 exec 换成 node，进程号不变，RSS 采样照旧
const server = spawn(CPUS ? "taskset" : process.execPath, CPUS ? ["-c", CPUS, process.execPath, ...nodeArgs] : nodeArgs, {
  cwd: config.root,
  env: { ...process.env, TV_DB: "tradvoy_perf", TV_PORT: String(PORT), TV_LOG_LEVEL: "warn", TV_PUBLIC_ORIGIN: BASE },
  stdio: ["ignore", "inherit", "inherit"],
});
const rssMb = () => {
  const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${server.pid}/status`, "utf8"));
  return m ? Number(m[1]) / 1024 : 0;
};
/** 数据库实例的内存：postmaster 及其子进程的 PSS 之和（共享缓冲按进程平摊，不重复计算）。 */
function pgPssMb(): number {
  if (!PG_PID) return 0;
  const pids = [PG_PID];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const ppid = Number(readFileSync(`/proc/${d}/stat`, "utf8").split(") ")[1]!.split(" ")[1]);
      if (ppid === PG_PID) pids.push(Number(d));
    } catch {}
  }
  let kb = 0;
  for (const pid of pids) {
    try {
      kb += Number(/^Pss:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))?.[1] ?? 0);
    } catch {}
  }
  return kb / 1024;
}
async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/v1/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("服务没起来");
}

try {
  await waitReady();
  const login = await fetch(`${BASE}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ identifier: "manager.a@tradvoy.local", password: "Tradvoy#2026" }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const get = async <T>(path: string) => (await (await fetch(BASE + path, { headers: { cookie } })).json()) as T;
  const leads = await get<{ data: { id: string }[]; meta: { total: number } }>("/v1/records/leads?pageSize=50");
  const opp = await get<{ data: { id: string; stageId: string }[] }>("/v1/records/opportunities?pageSize=1");
  const lastPage = Math.ceil(leads.meta.total / 20);
  await new Promise((r) => setTimeout(r, 1500));
  const idle = rssMb();
  const pgIdle = pgPssMb();

  const enc = encodeURIComponent;
  const scenarios: [string, string[]][] = [
    ["线索列表第 1 页", ["/v1/records/leads"]],
    [`线索列表末页（第 ${lastPage} 页）`, [`/v1/records/leads?page=${lastPage}`]],
    ["线索名称搜索", ["/v1/records/leads?q=Lead%20777", "/v1/records/leads?q=Lead%201234"]],
    ["线索按自定义字段筛选", [`/v1/records/leads?custom=${enc(JSON.stringify({ cf_perf0001: "v7" }))}`]],
    ["线索按来源筛选 + 按名称排序", [`/v1/records/leads?filter=${enc(JSON.stringify({ source: ["website", "ai"] }))}&sort=name`]],
    ["商机按阶段筛选", [`/v1/records/opportunities?filter=${enc(JSON.stringify({ stageId: opp.data[0].stageId }))}`]],
    ["公司列表", ["/v1/records/companies"]],
    ["线索详情", leads.data.map((l) => `/v1/records/leads/${l.id}`)],
  ];
  let peak = idle;
  let pgPeak = pgIdle;
  let boxPeak = idle + pgIdle;
  const sampler = setInterval(() => {
    const r = rssMb();
    const g = pgPssMb();
    peak = Math.max(peak, r);
    pgPeak = Math.max(pgPeak, g);
    boxPeak = Math.max(boxPeak, r + g);
  }, 500);
  type Row = { name: string; rps: number; p50: number; p95: number; p99: number; non2xx: number; errors: number };
  const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? 0;
  const online = async (name: string, paths: string[]): Promise<Row> => {
    const lat: number[] = [];
    let non2xx = 0;
    let errors = 0;
    const end = Date.now() + DURATION * 1000;
    const user = async (u: number) => {
      for (let i = u; Date.now() < end; i++) {
        await new Promise((r) => setTimeout(r, -Math.log(1 - Math.random()) * 1000));
        const t0 = performance.now();
        try {
          const res = await fetch(BASE + paths[i % paths.length], { headers: { cookie } });
          await res.arrayBuffer();
          if (res.status >= 300) non2xx++;
          lat.push(performance.now() - t0);
        } catch {
          errors++;
        }
      }
    };
    await Promise.all(Array.from({ length: CONNECTIONS }, (_, u) => user(u)));
    lat.sort((a, b) => a - b);
    const row = {
      name,
      rps: Math.round(lat.length / DURATION),
      p50: Math.round(pct(lat, 50)),
      p95: Math.round(pct(lat, 95)),
      p99: Math.round(pct(lat, 99)),
      non2xx,
      errors,
    };
    console.log(`[online] ${name}: ${row.rps} req/s, p50 ${row.p50}ms, p95 ${row.p95}ms, p99 ${row.p99}ms, 非 2xx ${non2xx}`);
    return row;
  };
  /** 混合业务：每个虚拟用户按比例点列表 / 搜索 / 详情 / 改一条 / 新建一条（约 15% 写）。 */
  const mixed = async (): Promise<Row> => {
    const lat: number[] = [];
    let non2xx = 0;
    let errors = 0;
    const end = Date.now() + DURATION * 1000;
    const tenant = (await get<{ tenant: { id: string } }>("/v1/auth/me")).tenant.id;
    const h = { cookie, "content-type": "application/json", origin: BASE, "x-tenant-id": tenant };
    const step = (u: number, i: number): [string, RequestInit] => {
      const x = Math.random();
      const id = leads.data[(u + i) % leads.data.length]!.id;
      if (x < 0.35) return [`/v1/records/leads?page=${1 + ((u + i) % 20)}`, { headers: h }];
      if (x < 0.5) return [`/v1/records/leads?q=Lead%20${(u * 37 + i) % 10000}`, { headers: h }];
      if (x < 0.75) return [`/v1/records/leads/${id}`, { headers: h }];
      if (x < 0.85) return ["/v1/records/opportunities", { headers: h }];
      if (x < 0.95) return [`/v1/records/leads/${id}`, { method: "PATCH", headers: h, body: JSON.stringify({ city: `压测${u}` }) }];
      return ["/v1/records/leads", { method: "POST", headers: h, body: JSON.stringify({ name: `压测新建 ${u}-${i}`, source: "website" }) }];
    };
    const user = async (u: number) => {
      for (let i = 0; Date.now() < end; i++) {
        await new Promise((r) => setTimeout(r, -Math.log(1 - Math.random()) * 1000));
        const [path, init] = step(u, i);
        const t0 = performance.now();
        try {
          const res = await fetch(BASE + path, init);
          await res.arrayBuffer();
          if (res.status >= 300) non2xx++;
          lat.push(performance.now() - t0);
        } catch {
          errors++;
        }
      }
    };
    await Promise.all(Array.from({ length: CONNECTIONS }, (_, u) => user(u)));
    lat.sort((a, b) => a - b);
    const row = {
      name: "混合业务（列表 / 搜索 / 详情 / 改 / 新建，约 15% 写）",
      rps: Math.round(lat.length / DURATION),
      p50: Math.round(pct(lat, 50)),
      p95: Math.round(pct(lat, 95)),
      p99: Math.round(pct(lat, 99)),
      non2xx,
      errors,
    };
    console.log(`[online] ${row.name}: ${row.rps} req/s, p50 ${row.p50}ms, p95 ${row.p95}ms, p99 ${row.p99}ms, 非 2xx ${non2xx}`);
    return row;
  };
  const run = async (mode: "online" | "saturate"): Promise<Row[]> => {
    const out: Row[] = [];
    for (const [name, paths] of scenarios) {
      if (mode === "online") {
        out.push(await online(name, paths));
        continue;
      }
      const r = await autocannon({
        url: BASE,
        connections: CONNECTIONS,
        duration: DURATION,
        headers: { cookie },
        requests: paths.map((path) => ({ method: "GET", path })),
      });
      const p95 = (r.latency as unknown as Record<string, number>).p95 ?? r.latency.p97_5;
      out.push({ name, rps: Math.round(r.requests.average), p50: r.latency.p50, p95, p99: r.latency.p99, non2xx: r.non2xx, errors: r.errors + r.timeouts });
      console.log(
        `[${mode}] ${name}: ${Math.round(r.requests.average)} req/s, p50 ${r.latency.p50}ms, p95 ${p95}ms, p99 ${r.latency.p99}ms, 非 2xx ${r.non2xx}`,
      );
    }
    return out;
  };
  const rows = [...(await run("online")), await mixed()];
  const saturated = await run("saturate");
  clearInterval(sampler);
  const table = (rs: Row[]) =>
    `| 场景 | 吞吐 (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | 非 2xx / 错误 |\n|---|---|---|---|---|---|\n` +
    rs.map((r) => `| ${r.name} | ${r.rps} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.non2xx} / ${r.errors} |`).join("\n");

  const failures = [
    ...rows.filter((r) => r.p95 > LIMITS.p95Ms).map((r) => `${r.name} p95 ${r.p95}ms > ${LIMITS.p95Ms}ms`),
    ...[...rows, ...saturated].filter((r) => r.non2xx || r.errors).map((r) => `${r.name} 有 ${r.non2xx} 个非 2xx、${r.errors} 个错误`),
    ...(idle > LIMITS.idleMb ? [`空闲内存 ${idle.toFixed(0)}MB > ${LIMITS.idleMb}MB`] : []),
    ...(peak > LIMITS.peakMb ? [`峰值内存 ${peak.toFixed(0)}MB > ${LIMITS.peakMb}MB`] : []),
    ...(PG_PID && boxPeak > LIMITS.boxMb ? [`服务 + 数据库峰值 ${boxPeak.toFixed(0)}MB > ${LIMITS.boxMb}MB`] : []),
  ];
  const md = `# 压测结果（pnpm perf:load）

- 时间：${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（北京时间）
- 数据：tradvoy_perf，两家公司各 1 万线索 / 3 千公司 / 2 万商机，线索带 20 个自定义字段（\`pnpm perf:seed\`）
- 身份：公司 A 销售经理（团队范围，能看全公司）
- 并发：${CONNECTIONS} 个连接，每个场景持续 ${DURATION} 秒；服务端单进程，数据库连接池 ${process.env.TV_PG_POOL ?? 30}
- 机器：${
    CPUS
      ? `服务进程钉在 CPU ${CPUS}（taskset）${HEAP ? `，Node 堆上限 ${HEAP} MB` : ""}；${process.env.TV_PERF_BOX_NOTE ?? ""}`
      : `${readFileSync("/proc/cpuinfo", "utf8").match(/^processor/gm)?.length ?? "?"} 核（本地开发机，和其他程序共用；未做 2 核 2GB 限额复测）`
  }

## 在线用户档（300 个虚拟用户，各自平均每秒 1 个请求、到达时间随机错开）——按 §2.3 判定

${table(rows)}

## 饱和档（300 个连接不停发，无思考时间）——测吞吐上限，延迟≈并发 ÷ 吞吐，只记录

${table(saturated)}

- 服务进程内存：空闲 ${idle.toFixed(0)} MB，压测峰值 ${peak.toFixed(0)} MB（指标：空闲 ≤${LIMITS.idleMb} MB，峰值 ≤${LIMITS.peakMb} MB）${
    PG_PID
      ? `\n- 数据库实例内存（PSS 合计）：空闲 ${pgIdle.toFixed(0)} MB，峰值 ${pgPeak.toFixed(0)} MB；服务 + 数据库同时刻峰值 ${boxPeak.toFixed(0)} MB（预算 ${LIMITS.boxMb} MB）`
      : ""
  }
- 结论：${failures.length ? "未达标——" + failures.join("；") : `在线用户档全部达标（列表 p95 ≤${LIMITS.p95Ms}ms），两档都没有非 2xx`}
`;
  writeFileSync(resolve(config.root, OUT), md);
  console.log(md);
  process.exitCode = failures.length ? 1 : 0;
} finally {
  server.kill("SIGTERM");
}
