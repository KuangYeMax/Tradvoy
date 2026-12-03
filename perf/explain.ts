// pnpm perf:explain：在 tradvoy_perf 上真实调用主要接口，抓下应用实际发出的每条 SQL，
// 再以应用角色 + 公司上下文逐条跑 EXPLAIN (ANALYZE, BUFFERS)，写 docs/perf/explain.md。
// 门禁：业务大表出现 Seq Scan，或单条执行超过 200ms（§2.3 第 4、6 条），退出码 1。先跑 pnpm perf:seed。
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Kysely, PostgresDialect } from "kysely";
import { buildApp } from "../server/app.ts";
import { config } from "../server/config.ts";
import { adminClient, appPool } from "../server/db/pool.ts";
import type { DB } from "../server/db/schema.ts";
import { DEMO_PASSWORD } from "../scripts/fixtures.ts";

const BIG = /Seq Scan on (leads|companies|contacts|opportunities|tasks|approvals|comments|audit_log|lead_name_grams|lead_custom_filter_terms)\b/;
const pool = appPool("tradvoy_perf", 2);
const captured: { label: string; sql: string; params: readonly unknown[] }[] = [];
let label = "";
const db = new Kysely<DB>({
  dialect: new PostgresDialect({ pool }),
  log: (e) => {
    // 只回放只读语句；索引的纯摘要函数可以回放，其他 app 函数默认排除。
    const sqlForSafeguard = e.query.sql.replaceAll("app.lead_custom_term(", "");
    if (label && e.level === "query" && /^\s*(select|with)\b/i.test(e.query.sql) && !/set_config|app\.\w+\(/.test(sqlForSafeguard))
      captured.push({ label, sql: e.query.sql, params: e.query.parameters });
  },
});
const app = buildApp(db);
const login = await app.request("/v1/auth/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier: "manager.a@tradvoy.local", password: DEMO_PASSWORD }),
});
const cookie = login.headers.get("set-cookie")!.split(";")[0];
const bound = { cookie, "x-tenant-id": ((await login.json()) as { tenant: { id: string } }).tenant.id };
const call = async (name: string, path: string, headers: Record<string, string> = bound) => {
  label = name;
  const res = await app.request(path, { headers });
  if (res.status !== 200) throw new Error(`${name} ${res.status} ${await res.text()}`);
  return (await res.json()) as { data: { id: string; stageId?: string; statusId?: string }[] };
};
const enc = encodeURIComponent;
const first = await call("线索列表第 1 页", "/v1/records/leads");
await call("成员候选（前 50 个）", "/v1/members/options");
await call("成员候选按姓名搜索", "/v1/members/options?q=a&limit=20");
await call("线索列表末页", "/v1/records/leads?page=500");
await call("线索名称搜索", "/v1/records/leads?q=Lead%20777");
await call("线索按自定义字段筛选", `/v1/records/leads?custom=${enc(JSON.stringify({ cf_perf0001: "v7" }))}`);
await call("线索按来源筛选 + 名称排序", `/v1/records/leads?filter=${enc(JSON.stringify({ source: ["website", "ai"] }))}&sort=name`);
await call("我负责的线索", "/v1/records/leads?scope=mine");
await call("线索列表按状态分组（按状态排序，每页 50）", "/v1/records/leads?sort=statusId&pageSize=50");
await call(
  "看板一列：某状态的线索（每列 50）",
  `/v1/records/leads?filter=${enc(JSON.stringify({ statusId: first.data[0].statusId }))}&sort=-updatedAt&pageSize=50`,
);
await call("关联候选：公司按名称前 200", "/v1/records/companies?pageSize=200&sort=name");
const opp = await call("商机列表", "/v1/records/opportunities?pageSize=1");
await call("商机按阶段筛选", `/v1/records/opportunities?filter=${enc(JSON.stringify({ stageId: opp.data[0].stageId }))}`);
await call("公司列表", "/v1/records/companies");
await call("线索详情", `/v1/records/leads/${first.data[0].id}`);
await call("线索动态", `/v1/records/leads/${first.data[0].id}/timeline`);
await call("线索评论", `/v1/records/leads/${first.data[0].id}/comments`);
await call("线索按状态分组计数（看板列头）", "/v1/records/leads/groups?by=statusId");
await call("线索按负责人分组计数", "/v1/records/leads/groups?by=ownerId");
await call("商机按阶段分组 + 金额合计", "/v1/records/opportunities/groups?by=stageId");
const co = await call("公司按名称排序", "/v1/records/companies?sort=name&pageSize=1");
await call("公司下的联系人", `/v1/records/contacts?filter=${enc(JSON.stringify({ companyId: co.data[0].id }))}`);
await call("公司下的商机", `/v1/records/opportunities?filter=${enc(JSON.stringify({ companyId: co.data[0].id }))}`);

// 成员列表（系统设置 → 用户管理，管理员才能看）：公司里补到 300 个成员（§2.3 的在线规模），看常用筛选、排序和末页
{
  const pre = adminClient("tradvoy_perf");
  await pre.connect();
  await pre.query(`
    WITH t AS (SELECT m.tenant_id, m.role_id FROM app.memberships m JOIN app.users u ON u.id = m.user_id WHERE u.email = 'manager.a@tradvoy.local'),
    need AS (SELECT g FROM generate_series(1, 300) g WHERE (SELECT count(*) FROM app.memberships WHERE tenant_id = (SELECT tenant_id FROM t)) < 300),
    u AS (INSERT INTO app.users (email, name) SELECT 'perf.member.' || g || '@example.com', '压测成员 ' || g FROM need ON CONFLICT DO NOTHING RETURNING id)
    INSERT INTO app.memberships (tenant_id, user_id, role_id, status)
    SELECT t.tenant_id, u.id, t.role_id, CASE WHEN random() < 0.1 THEN 'disabled' ELSE 'active' END FROM u, t`);
  await pre.end();
  const adminLogin = await app.request("/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: "admin.a@tradvoy.local", password: DEMO_PASSWORD }),
  });
  const adminHeaders = {
    cookie: adminLogin.headers.get("set-cookie")!.split(";")[0],
    "x-tenant-id": ((await adminLogin.json()) as { tenant: { id: string } }).tenant.id,
  };
  await call("成员列表第 1 页（加入时间倒序）", "/v1/members?pageSize=20", adminHeaders);
  await call("成员列表按状态筛选", "/v1/members?pageSize=20&status=active", adminHeaders);
  await call("成员列表按姓名排序 + 搜索", "/v1/members?pageSize=20&sort=name&q=%E6%88%90%E5%91%98", adminHeaders);
  await call("成员列表末页", "/v1/members?pageSize=20&page=16", adminHeaders);
}
label = "";

const me = (await (await app.request("/v1/auth/me", { headers: bound })).json()) as { user: { id: string }; tenant: { id: string } };
const [tenantId, userId] = [me.tenant.id, me.user.id];
const c = await pool.connect();
const problems: string[] = [];
let md = `# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> \`pnpm perf:explain\` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

`;
for (const q of captured) {
  await c.query("BEGIN");
  await c.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, userId]);
  const plan = (await c.query(`EXPLAIN (ANALYZE, BUFFERS) ${q.sql}`, q.params as unknown[])).rows.map((r) => r["QUERY PLAN"] as string).join("\n");
  await c.query("ROLLBACK");
  const ms = Number(/Execution Time: ([\d.]+) ms/.exec(plan)?.[1] ?? 0);
  if (BIG.test(plan)) problems.push(`${q.label}：大表顺序扫描`);
  if (ms > 200) problems.push(`${q.label}：执行 ${ms}ms`);
  md += `## ${q.label}（${ms.toFixed(2)} ms）\n\n\`\`\`sql\n${q.sql}\n\`\`\`\n\n\`\`\`\n${plan}\n\`\`\`\n\n`;
}
c.release();

// 特权函数（SECURITY DEFINER）内部的查询抓不到 SQL：用 auto_explain 把函数里每条语句的实际计划以 NOTICE 送回来。
const su = adminClient("tradvoy_perf");
await su.connect();
const plans: string[] = [];
su.on("notice", (n) => plans.push(String(n.message)));
await su.query("LOAD 'auto_explain'");
await su.query(
  "SET auto_explain.log_min_duration = 0; SET auto_explain.log_analyze = on; SET auto_explain.log_buffers = on; SET auto_explain.log_nested_statements = on; SET auto_explain.log_level = notice",
);
const platformId = (await su.query("SELECT id FROM app.users WHERE is_platform_admin LIMIT 1")).rows[0]?.id as string | undefined;
for (const [name, args] of [
  ["平台公司列表第 1 页", "NULL, NULL, 20, 0"],
  ["平台公司列表按名称搜索", "'Perf', NULL, 20, 0"],
] as const) {
  if (!platformId) break;
  await su.query("BEGIN");
  // 平台级规模：临时加 3000 家公司（事务结束回滚）
  await su.query("INSERT INTO app.tenants (name) SELECT 'Perf 租户 ' || g FROM generate_series(1, 3000) g");
  await su.query("ANALYZE app.tenants");
  await su.query("SET LOCAL ROLE tradvoy_app");
  await su.query("SELECT set_config('app.user_id', $1, true)", [platformId]);
  plans.length = 0;
  await su.query(`SELECT * FROM app.platform_list_tenants(${args})`);
  await su.query("ROLLBACK");
  const inner = plans.join("\n\n");
  const ms = Math.max(0, ...[...inner.matchAll(/duration: ([\d.]+) ms/gi)].map((m) => Number(m[1])));
  if (BIG.test(inner)) problems.push(`${name}：大表顺序扫描`);
  if (ms > 200) problems.push(`${name}：执行 ${ms}ms`);
  md += `## ${name}（特权函数内部，${ms.toFixed(2)} ms）\n\n\`\`\`\n${inner}\n\`\`\`\n\n`;
  captured.push({ label: name, sql: "", params: [] });
}
await su.end();
md += problems.length ? `**未通过**：${problems.join("；")}\n` : `**通过**：${captured.length} 条查询，没有大表顺序扫描，全部低于 200ms。\n`;
writeFileSync(resolve(config.root, "docs/perf/explain.md"), md);
await db.destroy();
if (problems.length) {
  for (const p of problems) console.error("✗", p);
  process.exit(1);
}
console.log(`✓ EXPLAIN：${captured.length} 条查询，没有大表顺序扫描，全部低于 200ms → docs/perf/explain.md`);
