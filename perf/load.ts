// pnpm perf:load：起一个真实服务进程（连 tradvoy_perf），用 autocannon 300 个连接打主要列表 / 筛选 / 详情接口，
// 同时按 200ms 采样服务进程 RSS。常规在线档之后可选跑饱和档：
//   在线用户：300 个虚拟用户各自循环「思考（指数分布，平均 1 秒）→ 发请求 → 等响应」，到达时间错开、不齐步，
//            相当于 300 人同时在线且每人每秒点一次（比真实使用密得多）——按 §2.3 指标判定；
//   饱和：300 个连接不停发（没有思考时间），测吞吐上限，只记录不判定延迟。
// 结果写 docs/perf/load.md，在线用户档任何一项超指标、或任何一档出现非 2xx，退出码 1。
// 先在隔离实例运行 TV_PERF_RESET=1 pnpm perf:seed。外部 API 模式见 docs/perf/mixed-load.md。
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import autocannon from "autocannon";
import { config } from "../server/config.ts";

const PORT = Number(process.env.TV_PERF_PORT ?? 8817);
const BASE = `http://127.0.0.1:${PORT}`;
const CONNECTIONS = Number(process.env.TV_PERF_CONN ?? 300);
const DURATION = Number(process.env.TV_PERF_SECONDS ?? 15);
const BOARD = process.env.TV_PERF_INCLUDE_BOARD === "1";
const BOARD_PATH = "/v1/records/leads/board-initial";
type BoardResult = { mode?: string; total?: number; columns?: { count: number; cards: unknown[] }[] };
const isBatchedBoard = (result: BoardResult | null): result is Required<BoardResult> =>
  result?.mode === "batch" &&
  typeof result.total === "number" &&
  Array.isArray(result.columns) &&
  result.columns.length > 0 &&
  result.columns.every((column) => Array.isArray(column?.cards) && column.cards.length <= 20);
const externalPid = process.env.TV_PERF_API_PID ? Number(process.env.TV_PERF_API_PID) : undefined;
const OUT = resolve(config.root, process.env.TV_PERF_OUT ?? "docs/perf/load.md");
if (!Number.isInteger(CONNECTIONS) || CONNECTIONS < 1 || CONNECTIONS > 300 || !Number.isInteger(DURATION) || DURATION < 1 || DURATION > 300)
  throw new Error("TV_PERF_CONN 需为 1–300，TV_PERF_SECONDS 需为 1–300");
if (!(config.pg.host.startsWith("/") || ["127.0.0.1", "::1", "localhost"].includes(config.pg.host))) throw new Error("压测只能使用本机 PG");
if (
  externalPid !== undefined &&
  (!Number.isInteger(externalPid) || externalPid <= 1 || !readFileSync(`/proc/${externalPid}/environ`, "utf8").split("\0").includes("TV_DB=tradvoy_perf"))
)
  throw new Error("外部 API 必须是此测试进程的本人可读 PID，且以 TV_DB=tradvoy_perf 启动");
const LIMITS = { p95Ms: 200, idleMb: 150, peakMb: 500 };

const server =
  externalPid === undefined
    ? spawn(process.execPath, ["--import", "tsx", "server/main.ts"], {
        cwd: config.root,
        env: { ...process.env, TV_DB: "tradvoy_perf", TV_PORT: String(PORT), TV_HOST: "127.0.0.1", TV_LOG_LEVEL: "warn", TV_PUBLIC_ORIGIN: BASE },
        stdio: ["ignore", "inherit", "inherit"],
      })
    : undefined;
const apiPid = externalPid ?? server?.pid;
if (!apiPid) throw new Error("无法取得 API PID");
const rssMb = () => {
  const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${apiPid}/status`, "utf8"));
  if (!m) throw new Error("API RSS 不可读");
  return Number(m[1]) / 1024;
};
async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/v1/health`, { redirect: "error", signal: AbortSignal.timeout(2_000) })).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("服务没起来");
}

try {
  await waitReady();
  const login = await fetch(`${BASE}/v1/auth/login`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ identifier: "manager.a@tradvoy.local", password: "Tradvoy#2026" }),
  });
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  if (!login.ok || !cookie) throw new Error(`合成账号登录失败：HTTP ${login.status}`);
  const auth = { cookie, "x-tenant-id": ((await login.json()) as { tenant: { id: string } }).tenant.id };
  const get = async <T>(path: string) => {
    const res = await fetch(BASE + path, { headers: auth, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`压测数据预检失败：HTTP ${res.status}`);
    return (await res.json()) as T;
  };
  const leads = await get<{ data: { id: string }[]; meta: { total: number } }>("/v1/records/leads?pageSize=50");
  const opp = await get<{ data: { id: string; stageId: string }[] }>("/v1/records/opportunities?pageSize=1");
  if (leads.meta.total < 10_000 || !leads.data.length || !opp.data.length) throw new Error("请先生成专用压测数据");
  const lastPage = Math.ceil(leads.meta.total / 20);
  if (BOARD) {
    const initial = await get<BoardResult>(BOARD_PATH);
    if (!isBatchedBoard(initial) || initial.total !== leads.meta.total) throw new Error("线索看板首屏预检不符，不能将旧路径计作批量首屏");
  }
  await new Promise((r) => setTimeout(r, 1500));
  const idle = rssMb();

  const enc = encodeURIComponent;
  const scenarios: [string, string[]][] = [
    ["线索列表第 1 页", ["/v1/records/leads"]],
    [`线索列表末页（第 ${lastPage} 页）`, [`/v1/records/leads?page=${lastPage}`]],
    ["线索名称搜索", ["/v1/records/leads?q=Lead%20777", "/v1/records/leads?q=Lead%201234"]],
    ["线索按自定义字段筛选", [`/v1/records/leads?custom=${enc(JSON.stringify({ cf_perf0001: "v7" }))}`]],
    ["线索按来源筛选 + 按名称排序", [`/v1/records/leads?filter=${enc(JSON.stringify({ source: ["website", "ai"] }))}&sort=name`]],
    ["商机按阶段筛选", [`/v1/records/opportunities?filter=${enc(JSON.stringify({ stageId: opp.data[0].stageId }))}`]],
    ["公司列表", ["/v1/records/companies"]],
    ["看板列头：线索按状态分组计数", ["/v1/records/leads/groups?by=statusId"]],
    ["商机按阶段分组 + 金额合计", ["/v1/records/opportunities/groups?by=stageId"]],
    ["线索详情", leads.data.map((l) => `/v1/records/leads/${l.id}`)],
  ];
  if (BOARD) scenarios.push(["线索看板首次打开", [BOARD_PATH]]);
  let peak = idle;
  const sampler = setInterval(() => (peak = Math.max(peak, rssMb())), 200);
  type Row = { name: string; rps: number; p50: number; p95: number; p99: number; non2xx: number; errors: number };
  const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? 0;
  const mixedDetail: string[] = [];
  const mixedBoard = { times: [] as number[], non2xx: 0, errors: 0 };
  const boardRejected = new Map<string, { fallback: number; invalid: number }>();
  type RequestSample = { path: string; method?: "PATCH" | "POST"; body?: string };
  const online = async (name: string, request: (u: number, i: number) => RequestSample): Promise<Row> => {
    const lat: number[] = [];
    let non2xx = 0;
    let errors = 0;
    const end = Date.now() + DURATION * 1000;
    const byOperation = new Map<string, number[]>();
    const user = async (u: number) => {
      for (let i = u; Date.now() < end; i++) {
        await new Promise((r) => setTimeout(r, -Math.log(1 - Math.random()) * 1000));
        if (Date.now() >= end) break;
        const { path, method, body } = request(u, i);
        const asMixedBoard = name === "混合业务（含看板和写入）" && path === BOARD_PATH;
        const t0 = performance.now();
        try {
          const res = await fetch(BASE + path, {
            method,
            body,
            headers: { ...auth, ...(method ? { "content-type": "application/json", origin: BASE } : {}) },
            redirect: "error",
            signal: AbortSignal.timeout(10_000),
          });
          if (path === BOARD_PATH && res.ok) {
            const result = (await res.json().catch(() => null)) as BoardResult | null;
            if (!isBatchedBoard(result)) {
              const rejected = boardRejected.get(name) ?? { fallback: 0, invalid: 0 };
              rejected[result?.mode === "fallback" ? "fallback" : "invalid"]++;
              boardRejected.set(name, rejected);
              continue;
            }
          } else {
            await res.arrayBuffer();
          }
          if (!res.ok) {
            non2xx++;
            if (asMixedBoard) mixedBoard.non2xx++;
          }
          const ms = performance.now() - t0;
          lat.push(ms);
          if (asMixedBoard) mixedBoard.times.push(ms);
          if (name.startsWith("混合")) {
            const op =
              method ??
              (path === BOARD_PATH
                ? "看板首屏"
                : path.includes("?custom=")
                  ? "按字段筛选"
                  : path.includes("?q=")
                    ? "名称搜索"
                    : path.includes("?page=")
                      ? "分页"
                      : path.includes("/opportunities")
                        ? "商机列表"
                        : "详情");
            const times = byOperation.get(op) ?? [];
            times.push(ms);
            byOperation.set(op, times);
          }
        } catch {
          errors++;
          if (asMixedBoard) mixedBoard.errors++;
        }
      }
    };
    await Promise.all(Array.from({ length: CONNECTIONS }, (_, u) => user(u)));
    lat.sort((a, b) => a - b);
    if (!lat.length) errors++;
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
    for (const [op, times] of byOperation) {
      times.sort((a, b) => a - b);
      mixedDetail.push(`| ${name} | ${op} | ${times.length} | ${Math.round(pct(times, 50))} | ${Math.round(pct(times, 95))} |`);
    }
    return row;
  };
  const run = async (mode: "online" | "saturate"): Promise<Row[]> => {
    const out: Row[] = [];
    for (const [name, paths] of scenarios) {
      if (mode === "online") {
        out.push(await online(name, (_u, i) => ({ path: paths[i % paths.length] })));
        continue;
      }
      const r = await autocannon({
        url: BASE,
        connections: CONNECTIONS,
        duration: DURATION,
        headers: auth,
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
  const baseWrites = { patch: 0, create: 0 };
  const boardWrites = { patch: 0, create: 0 };
  const mixed = (u: number, i: number, board = false): RequestSample => {
    const writes = board ? boardWrites : baseWrites;
    const step = i % 20;
    if (board && step < 3) return { path: BOARD_PATH };
    const id = leads.data[(u + i) % leads.data.length].id;
    if (step < 6) return { path: `/v1/records/leads?page=${1 + (i % 20)}` };
    if (step < 9) return { path: scenarios[2][1][i % 2] };
    if (step < 11) return { path: scenarios[3][1][0] };
    if (step < 15) return { path: `/v1/records/leads/${id}` };
    if (step < 17) return { path: "/v1/records/opportunities" };
    if (step < 19) {
      writes.patch++;
      return { path: `/v1/records/leads/${id}`, method: "PATCH", body: JSON.stringify({ city: `压测城市 ${u}` }) };
    }
    writes.create++;
    return { path: "/v1/records/leads", method: "POST", body: JSON.stringify({ name: `合成压测 ${u}-${i}`, source: "website" }) };
  };
  const mixedOnly = process.env.TV_PERF_MIXED_ONLY === "1";
  const rows = mixedOnly ? [] : await run("online");
  if (BOARD && mixedOnly) rows.push(await online("线索看板首次打开", () => ({ path: BOARD_PATH })));
  rows.push(await online("混合业务（含修改和新建）", (u, i) => mixed(u, i)));
  if (BOARD) rows.push(await online("混合业务（含看板和写入）", (u, i) => mixed(u, i, true)));
  mixedBoard.times.sort((a, b) => a - b);
  const boardMixedP95 = Math.round(pct(mixedBoard.times, 95));
  const saturated = process.env.TV_PERF_SATURATE === "1" ? await run("saturate") : [];
  clearInterval(sampler);
  const table = (rs: Row[]) =>
    `| 场景 | 吞吐 (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | 非 2xx / 错误 |\n|---|---|---|---|---|---|\n` +
    rs.map((r) => `| ${r.name} | ${r.rps} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.non2xx} / ${r.errors} |`).join("\n");

  const failures = [
    ...(!baseWrites.patch || !baseWrites.create ? ["混合负载未覆盖两类写入"] : []),
    ...(BOARD && (!boardWrites.patch || !boardWrites.create) ? ["含看板的混合负载未覆盖两类写入"] : []),
    ...(BOARD && !mixedBoard.times.length ? ["混合负载没有看板首屏请求结果"] : []),
    ...(BOARD && boardMixedP95 > LIMITS.p95Ms ? [`混合档看板首屏 p95 ${boardMixedP95}ms > ${LIMITS.p95Ms}ms`] : []),
    ...(BOARD && (mixedBoard.non2xx || mixedBoard.errors) ? [`混合档看板首屏有 ${mixedBoard.non2xx} 个非 2xx、${mixedBoard.errors} 个错误`] : []),
    ...Array.from(boardRejected, ([name, counts]) => `${name} 有 ${counts.fallback} 个回退、${counts.invalid} 个格式无效的成功 HTTP 响应`),
    ...rows.filter((r) => r.p95 > LIMITS.p95Ms).map((r) => `${r.name} p95 ${r.p95}ms > ${LIMITS.p95Ms}ms`),
    ...[...rows, ...saturated].filter((r) => r.non2xx || r.errors).map((r) => `${r.name} 有 ${r.non2xx} 个非 2xx、${r.errors} 个错误`),
    ...(idle > LIMITS.idleMb ? [`空闲内存 ${idle.toFixed(0)}MB > ${LIMITS.idleMb}MB`] : []),
    ...(peak > LIMITS.peakMb ? [`峰值内存 ${peak.toFixed(0)}MB > ${LIMITS.peakMb}MB`] : []),
  ];
  const md = `# 压测结果（pnpm perf:load）

- 时间：${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（北京时间）
- 数据：tradvoy_perf，两家公司各 1 万线索 / 3 千公司 / 2 万商机，线索带 20 个自定义字段（\`pnpm perf:seed\`）
- 身份：公司 A 销售经理（团队范围，能看全公司）
- 并发：${CONNECTIONS} 个连接，每个场景持续 ${DURATION} 秒；服务端单进程，数据库连接池 ${process.env.TV_PG_POOL ?? 30}
- API 模式：${externalPid ? "外部进程（限额须另附 cgroup 证据）" : "脚本自启（未证明整机硬限）"}
- 混合负载写请求尝试：修改 ${baseWrites.patch}，新建 ${baseWrites.create}
${BOARD ? `- 含看板混合档：修改 ${boardWrites.patch}，新建 ${boardWrites.create}；看板样本 ${mixedBoard.times.length}，p95 ${boardMixedP95} ms，非 2xx / 错误 ${mixedBoard.non2xx} / ${mixedBoard.errors}` : ""}
${BOARD ? `- 在线档看板回退 / 格式无效：${Array.from(boardRejected, ([name, counts]) => `${name} ${counts.fallback} / ${counts.invalid}`).join("；") || "0 / 0"}` : ""}
- 仅测已实现的接口；仪表盘、邮件归集未在本批验证。

## 在线用户档（${CONNECTIONS} 个虚拟用户，各自平均每秒 1 个请求、到达时间随机错开）——按 §2.3 判定

${table(rows)}

| 混合场景 | 操作 | 完成请求数 | p50 (ms) | p95 (ms) |
|---|---|---|---|---|
${mixedDetail.join("\n")}

## 饱和档（${CONNECTIONS} 个连接不停发，无思考时间）——测吞吐上限，延迟≈并发 ÷ 吞吐，只记录

${table(saturated)}

- 服务进程内存：空闲 ${idle.toFixed(0)} MB，压测峰值 ${peak.toFixed(0)} MB（指标：空闲 ≤${LIMITS.idleMb} MB，峰值 ≤${LIMITS.peakMb} MB）
- 结论：${failures.length ? "未达标——" + failures.join("；") : `本轮脚本指标达标（p95 ≤${LIMITS.p95Ms}ms），不代表整机硬限或整体验收通过`}
`;
  writeFileSync(OUT, md);
  console.log(md);
  process.exitCode = failures.length ? 1 : 0;
} finally {
  server?.kill("SIGTERM");
}
