// pnpm perf:seed：建 tradvoy_perf 压测库。公司 A：3 千公司、1 万线索、2 万商机、20 个线索自定义字段；
// 公司 B 同样规模（让按公司隔离的过滤真正起作用，而不是一家公司独占整张表）。全部用 SQL 批量生成，几秒完成。
import { config } from "../server/config.ts";
import { adminClient } from "../server/db/pool.ts";
import { ensureFixtures } from "../scripts/fixtures.ts";
import { migrate } from "../scripts/migrate.ts";

export const PERF_DB = "tradvoy_perf";
const SCALE = { companies: 3000, leads: 10000, opportunities: 20000, customFields: 20 };

if (process.env.TV_PERF_RESET !== "1" || !(config.pg.host.startsWith("/") || ["127.0.0.1", "::1", "localhost"].includes(config.pg.host))) {
  throw new Error("只允许在独立本机 PostgreSQL 造合成数据；确认后设置 TV_PERF_RESET=1");
}
const maintenance = adminClient("postgres");
await maintenance.connect();
try {
  await maintenance.query("DROP DATABASE IF EXISTS tradvoy_perf WITH (FORCE)");
  await maintenance.query("CREATE DATABASE tradvoy_perf");
} finally {
  await maintenance.end();
}
await migrate(PERF_DB, true);
const c = adminClient(PERF_DB);
await c.connect();
const f = await ensureFixtures(c);
const started = Date.now();
for (const key of ["a", "b"] as const) {
  const t = f.tenants[key];
  const owners = Object.values(t.users).map((u) => u.id);
  const p = [t.id, owners];
  await c.query("BEGIN");
  await c.query(
    `INSERT INTO app.custom_field_defs (tenant_id, object, key, name, type, sort)
     SELECT $1, 'leads', 'cf_perf' || lpad(i::text, 4, '0'), '压测字段' || i, CASE WHEN i % 4 = 0 THEN 'number' ELSE 'text' END, i
     FROM generate_series(1, ${SCALE.customFields}) i`,
    [t.id],
  );
  await c.query(
    `INSERT INTO app.companies (tenant_id, name, owner_id, created_by, source, status_id, country, industry, updated_at)
     SELECT $1, '压测客户 ' || i, ($2::uuid[])[1 + i % 3], ($2::uuid[])[1], (ARRAY['exhibition','website','referral','ai'])[1 + i % 4],
       (SELECT id FROM app.options WHERE tenant_id = $1 AND set_key = 'companyStatus' ORDER BY sort OFFSET i % 3 LIMIT 1),
       (ARRAY['DE','US','BR','AE','JP'])[1 + i % 5], (ARRAY['machinery','textiles','electronics'])[1 + i % 3], now() - (i || ' minutes')::interval
     FROM generate_series(1, ${SCALE.companies}) i`,
    p,
  );
  await c.query(
    `INSERT INTO app.leads (tenant_id, name, company, email, owner_id, created_by, source, status_id, country, custom, updated_at)
     SELECT $1, 'Lead ' || i, 'Buyer Co ' || (i % 2000), 'lead' || i || '@buyer' || (i % 2000) || '.example', ($2::uuid[])[1 + i % 3], ($2::uuid[])[1],
       (ARRAY['exhibition','website','referral','ai'])[1 + i % 4],
       (SELECT id FROM app.options WHERE tenant_id = $1 AND set_key = 'leadStatus' AND key = (ARRAY['new','working','nurturing'])[1 + i % 3]),
       (ARRAY['DE','US','BR','AE','JP'])[1 + i % 5],
       (SELECT jsonb_object_agg('cf_perf' || lpad(k::text, 4, '0'), CASE WHEN k % 4 = 0 THEN to_jsonb(i % 500) ELSE to_jsonb('v' || ((i + k) % 50)) END) FROM generate_series(1, ${SCALE.customFields}) k),
       now() - (i || ' minutes')::interval
     FROM generate_series(1, ${SCALE.leads}) i`,
    p,
  );
  await c.query(
    `WITH co AS (SELECT id, row_number() OVER () AS n FROM app.companies WHERE tenant_id = $1),
          st AS (SELECT id, row_number() OVER (ORDER BY sort) AS n FROM app.options WHERE tenant_id = $1 AND set_key = 'stage' AND kind = 'open')
     INSERT INTO app.opportunities (tenant_id, name, company_id, owner_id, created_by, stage_id, amount, currency, expected_close_at, source, updated_at)
     SELECT $1, '压测商机 ' || i, co.id, ($2::uuid[])[1 + i % 3], ($2::uuid[])[1], st.id, (i % 997) * 100, 'USD', current_date + (i % 120),
       (ARRAY['exhibition','website','referral','ai'])[1 + i % 4], now() - (i || ' seconds')::interval
     FROM generate_series(1, ${SCALE.opportunities}) i
     JOIN co ON co.n = 1 + i % ${SCALE.companies}
     JOIN st ON st.n = 1 + i % 6`,
    p,
  );
  // 联系人：每家公司 2 个；评论：每条线索 1 条
  await c.query(
    `INSERT INTO app.contacts (tenant_id, name, company_id, email, owner_id, created_by, gender, updated_at)
     SELECT $1, '压测联系人 ' || co.n || '-' || g, co.id, 'c' || co.n || '-' || g || '@perf.example', ($2::uuid[])[1 + (co.n % 3)::int], ($2::uuid[])[1],
       (ARRAY['male','female','unknown'])[1 + g], now() - (co.n || ' minutes')::interval
     FROM (SELECT id, row_number() OVER () AS n FROM app.companies WHERE tenant_id = $1) co, generate_series(1, 2) g`,
    p,
  );
  await c.query(
    `INSERT INTO app.comments (tenant_id, object, record_id, body, created_by, created_at)
     SELECT $1, 'leads', id, '压测评论：客户说下周回复', owner_id, updated_at FROM app.leads WHERE tenant_id = $1`,
    [t.id],
  );
  // 动态时间线：每条线索 / 商机一条「创建」，每条线索再两条字段变更（共约 5 万条 / 公司）
  await c.query(
    `INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, at)
     SELECT $1, owner_id, 'create', 'leads', id, '{}'::jsonb, updated_at - interval '2 days' FROM app.leads WHERE tenant_id = $1
     UNION ALL
     SELECT $1, owner_id, 'update', 'leads', id, jsonb_build_object('statusId', jsonb_build_object('from', null, 'to', status_id)), updated_at - (g || ' hours')::interval
       FROM app.leads, generate_series(1, 2) g WHERE tenant_id = $1
     UNION ALL
     SELECT $1, owner_id, 'create', 'opportunities', id, '{}'::jsonb, updated_at FROM app.opportunities WHERE tenant_id = $1`,
    [t.id],
  );
  await c.query("COMMIT");
}
await c.query("VACUUM ANALYZE");
const counts = (
  await c.query(
    "SELECT (SELECT count(*) FROM app.leads) l, (SELECT count(*) FROM app.companies) c, (SELECT count(*) FROM app.opportunities) o, (SELECT count(*) FROM app.contacts) k, (SELECT count(*) FROM app.comments) m, (SELECT count(*) FROM app.audit_log) a",
  )
).rows[0];
await c.end();
console.log(
  `✓ ${PERF_DB}：线索 ${counts.l}、公司 ${counts.c}、商机 ${counts.o}、动态 ${counts.a}（两家公司各一半），用时 ${((Date.now() - started) / 1000).toFixed(1)}s`,
);
