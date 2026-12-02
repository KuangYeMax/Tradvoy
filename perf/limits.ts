// pnpm perf:limits：资源上限实测（PR #2 审查 5）。服务进程钉在 2 个 CPU 核上（taskset），
// 同时发 20 个 19MB 上传 + 1 个超限上传 + 60 次错误登录，记录服务进程常驻内存峰值（VmHWM）和各请求结果，写 docs/perf/limits.md。
// 门禁：内存峰值 ≤ 500MB（§2.3）、超限上传 413、错误登录到上限后 429。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolve } from "node:path";
import { config } from "../server/config.ts";
import { adminClient, appPool } from "../server/db/pool.ts";

const PORT = Number(process.env.TV_PERF_PORT ?? 8818);
const BASE = `http://127.0.0.1:${PORT}`;
const STORAGE = mkdtempSync(join(tmpdir(), "tv-limits-")); // 实测上传写到临时目录，结束删掉
const server = spawn("taskset", ["-c", "0,1", process.execPath, "--max-old-space-size=384", "--import", "tsx", "server/main.ts"], {
  cwd: config.root,
  env: {
    ...process.env,
    TV_DB: "tradvoy_perf",
    TV_PORT: String(PORT),
    TV_LOG_LEVEL: "warn",
    TV_PUBLIC_ORIGIN: BASE,
    TV_STORAGE_DIR: STORAGE,
    TV_TRUST_PROXY: "1",
  },
  stdio: ["ignore", "inherit", "inherit"],
});
const status = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+) kB`).exec(readFileSync(`/proc/${server.pid}/status`, "utf8"))?.[1] ?? 0) / 1024;

async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/v1/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("服务没起来");
}
const count = (xs: number[]) => Object.entries(xs.reduce<Record<number, number>>((m, s) => ((m[s] = (m[s] ?? 0) + 1), m), {}));

const problems: string[] = [];
let md = "# 资源上限实测\n\n由 `pnpm perf:limits` 生成。服务进程 `taskset -c 0,1`（2 核）、`--max-old-space-size=384`，库 tradvoy_perf。\n\n";
try {
  await waitReady();
  // 上一轮实测留下的登录计数（同一个 127.0.0.1）会把这轮的正常登录也限住，先清空
  const reset = adminClient("tradvoy_perf");
  await reset.connect();
  await reset.query("DELETE FROM app.login_attempts");
  await reset.end();
  const login = await fetch(`${BASE}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: "manager.a@tradvoy.local", password: "Tradvoy#2026" }),
  });
  if (login.status !== 200) throw new Error(`登录失败 ${login.status} ${await login.text()}`);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  // 和网页一样带绑定公司（X-Tenant-Id），否则公司业务接口拒绝
  const auth = { cookie, "x-tenant-id": ((await login.json()) as { tenant: { id: string } }).tenant.id };
  const leadsRes = await fetch(`${BASE}/v1/records/leads?pageSize=1&scope=mine`, { headers: auth });
  if (leadsRes.status !== 200) throw new Error(`取线索失败 ${leadsRes.status} ${await leadsRes.text()}`);
  const lead = ((await leadsRes.json()) as { data: { id: string }[] }).data[0];
  await new Promise((r) => setTimeout(r, 1000));
  const idle = status("VmRSS");

  const payload = new Uint8Array(19 * 1024 * 1024);
  const up = async (bytes: Uint8Array) => {
    const fd = new FormData();
    fd.set("object", "leads");
    fd.set("recordId", lead.id);
    fd.set("file", new Blob([bytes as BlobPart], { type: "application/octet-stream" }), "big.bin");
    return (await fetch(`${BASE}/v1/attachments`, { method: "POST", headers: auth, body: fd })).status;
  };
  const started = performance.now();
  const uploads = await Promise.all(Array.from({ length: 20 }, () => up(payload)));
  const uploadMs = Math.round(performance.now() - started);
  const afterUploads = status("VmHWM");
  const tooBig = await up(new Uint8Array(21 * 1024 * 1024));
  const wrong = [];
  for (let i = 0; i < 60; i++)
    wrong.push(
      (
        await fetch(`${BASE}/v1/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: `nobody${i % 3}@example.com`, password: "x" }),
        })
      ).status,
    );
  const peak = status("VmHWM");
  md += `| 项目 | 结果 |\n|---|---|\n| 空闲内存 | ${idle.toFixed(0)} MB |\n| 20 个并发 19MB 上传 | ${count(uploads)
    .map(([s, n]) => `${s}×${n}`)
    .join(
      "、",
    )}，用时 ${uploadMs}ms（闸门同时 2 个，其余排队 / 超出队列 429） |\n| 上传后内存峰值 | ${afterUploads.toFixed(0)} MB |\n| 21MB 上传 | ${tooBig} |\n| 60 次错误登录（3 个账号轮流） | ${count(
    wrong,
  )
    .map(([s, n]) => `${s}×${n}`)
    .join("、")} |\n| 服务进程内存峰值（VmHWM） | ${peak.toFixed(0)} MB（上限 500MB） |\n`;
  if (peak > 500) problems.push(`内存峰值 ${peak.toFixed(0)}MB 超过 500MB`);
  if (tooBig !== 413) problems.push(`超限上传返回 ${tooBig}`);
  if (!wrong.includes(429)) problems.push("错误登录没有触发限流");
  if (uploads.some((s) => s !== 201 && s !== 429)) problems.push(`上传出现意外状态 ${uploads.join(",")}`);

  // 登录计数清理：先堆 20 万条过期计数（模拟长时间运行积压），两个“实例”同时按批清，期间持续登录，记清理批次耗时和登录延迟
  const su = adminClient("tradvoy_perf");
  await su.connect();
  await su.query(
    "INSERT INTO app.login_attempts (key, window_start, n) SELECT 'stale:' || g, now() - interval '3 hours', 1 FROM generate_series(1, 200000) g ON CONFLICT DO NOTHING",
  );
  await su.query("ANALYZE app.login_attempts");
  await su.end();
  // 默认规划参数下的清理计划（不关顺扫）
  const planClient = adminClient("tradvoy_perf");
  await planClient.connect();
  const plan = (
    await planClient.query(
      "EXPLAIN SELECT key FROM app.login_attempts WHERE window_start < now() - interval '1 hour' ORDER BY window_start LIMIT 1000 FOR UPDATE SKIP LOCKED",
    )
  ).rows
    .map((r) => String(Object.values(r)[0]).trim())
    .join(" → ");
  await planClient.end();
  if (!plan.includes("login_attempts_window")) problems.push(`清理没走时间索引：${plan}`);
  const pool = appPool("tradvoy_perf", 4);
  const batches: number[] = [];
  let swept = 0;
  const sweeper = async () => {
    for (;;) {
      const t0 = performance.now();
      const n = (await pool.query<{ n: number }>("SELECT app.login_attempts_sweep(3600, 1000) AS n")).rows[0]!.n;
      batches.push(performance.now() - t0);
      swept += n;
      if (n === 0) return;
    }
  };
  // 清理期间三路登录同时跑（服务开了 TV_TRUST_PROXY，用 X-Forwarded-For 模拟不同来源）：
  // 正常登录（正确密码、各自 IP）、错误密码（各自 IP 和账号，401）、同一 IP 连续错误（很快触发 429）。按结果分别记耗时。
  const byStatus: Record<string, number[]> = {};
  const state = { sweeping: true };
  const loop = async (kind: "ok" | "wrong" | "limited") => {
    for (let i = 0; state.sweeping || i < 60; i++) {
      const ip = kind === "limited" ? "10.9.9.9" : `10.${kind === "ok" ? 1 : 2}.${(i >> 8) & 255}.${i & 255}`;
      const body =
        kind === "ok"
          ? { identifier: "representative.a@tradvoy.local", password: "Tradvoy#2026" }
          : { identifier: kind === "wrong" ? `sweep${i}@example.com` : "limited@example.com", password: "x" };
      const t0 = performance.now();
      let key: string;
      try {
        const r = await fetch(`${BASE}/v1/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify(body),
        });
        await r.arrayBuffer();
        key = String(r.status);
      } catch {
        key = "异常";
      }
      (byStatus[key] ??= []).push(performance.now() - t0);
    }
  };
  const logins = Promise.all([loop("ok"), loop("wrong"), loop("limited")]);
  await Promise.all([sweeper(), sweeper()]);
  state.sweeping = false;
  await logins;
  await pool.end();
  const p = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))]!;
  const label: Record<string, string> = { "200": "正常登录 200", "401": "密码错误 401", "429": "限流 429" };
  md += `| 登录计数清理（20 万条积压，2 个清理者并发，每批 ≤1000） | 删 ${swept} 条，${batches.length} 批，单批 p95 ${p(batches, 0.95).toFixed(1)}ms / 最长 ${Math.max(...batches).toFixed(1)}ms |\n`;
  for (const [k, xs] of Object.entries(byStatus).sort())
    md += `| 清理期间 ${label[k] ?? `其他 ${k}`}（${xs.length} 次） | p50 ${p(xs, 0.5).toFixed(0)}ms / p95 ${p(xs, 0.95).toFixed(0)}ms / 最长 ${Math.max(...xs).toFixed(0)}ms |\n`;
  md += `\n清理查询的计划（默认规划参数，20 万行、已 ANALYZE）：\`${plan}\`\n`;
  if (swept < 200000) problems.push(`清理只删了 ${swept} 条`);
  if (Math.max(...batches) > 200) problems.push(`清理单批最长 ${Math.max(...batches).toFixed(0)}ms 超过 200ms`);
  if (!byStatus["200"]?.length) problems.push("清理期间没有成功的正常登录");
  if (Object.keys(byStatus).some((k) => !["200", "401", "429"].includes(k))) problems.push(`清理期间登录出现异常结果：${Object.keys(byStatus).join(",")}`);
  if (byStatus["200"] && p(byStatus["200"], 0.95) > 1000) problems.push(`清理期间正常登录 p95 ${p(byStatus["200"], 0.95).toFixed(0)}ms`);
} finally {
  server.kill("SIGTERM");
  rmSync(STORAGE, { recursive: true, force: true });
}
md += problems.length ? `\n**未通过**：${problems.join("；")}\n` : "\n**通过**。\n";
writeFileSync(resolve(config.root, "docs/perf/limits.md"), md);
if (problems.length) {
  for (const p of problems) console.error("✗", p);
  process.exit(1);
}
console.log("✓ 资源上限实测通过 → docs/perf/limits.md");
