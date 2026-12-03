// 行级安全与授权体检（CI 门禁）。查的是数据库里真实的状态，不是迁移文件的文字。
import type pg from "pg";

const NO_TENANT = new Set(["tenants", "users", "sessions", "login_attempts"]);
const SOFT_DELETE_ONLY = ["leads", "companies", "contacts", "opportunities", "tasks", "approvals", "comments", "audit_log"];
const IDENTITY_COLUMNS = ["id", "tenant_id", "created_at", "created_by"];

export type RlsReport = { ok: boolean; tables: number; policies: number; problems: string[] };

export async function rlsReport(c: pg.ClientBase): Promise<RlsReport> {
  const problems: string[] = [];
  const tables = (
    await c.query(`
    SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS force, pg_get_userbyid(c.relowner) AS owner,
      (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'app' AND p.tablename = c.relname) AS policies,
      EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'app' AND k.table_name = c.relname AND k.column_name = 'tenant_id') AS has_tenant
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p') ORDER BY 1`)
  ).rows as { name: string; rls: boolean; force: boolean; owner: string; policies: number; has_tenant: boolean }[];
  for (const t of tables) {
    if (!t.rls) problems.push(`${t.name}：没开行级安全`);
    if (!t.force) problems.push(`${t.name}：没有 FORCE（表主人能绕过）`);
    if (t.policies < 1) problems.push(`${t.name}：没有任何策略`);
    if (!t.has_tenant && !NO_TENANT.has(t.name)) problems.push(`${t.name}：没有 tenant_id`);
    if (t.owner !== "tradvoy_owner") problems.push(`${t.name}：表主人是 ${t.owner}，应为 tradvoy_owner`);
  }
  const role = (await c.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'tradvoy_app'")).rows[0];
  if (!role) problems.push("没有 tradvoy_app 账号");
  else if (role.rolsuper || role.rolbypassrls) problems.push("tradvoy_app 是超级用户或能绕过行级安全");

  const q = async (sql: string) => (await c.query(sql)).rows.map((r) => Object.values(r)[0] as string);
  const pw = await q("SELECT has_column_privilege('tradvoy_app', 'app.users', 'password_hash', 'SELECT')::text");
  if (pw[0] === "true") problems.push("tradvoy_app 能读 users.password_hash");
  const sess = await q("SELECT has_table_privilege('tradvoy_app', 'app.sessions', 'SELECT,INSERT,UPDATE,DELETE')::text");
  if (sess[0] === "true") problems.push("tradvoy_app 能直接读写 sessions");
  const la = await q("SELECT has_table_privilege('tradvoy_app', 'app.login_attempts', 'SELECT,INSERT,UPDATE,DELETE')::text");
  if (la[0] === "true") problems.push("tradvoy_app 能直接读写 login_attempts");
  const idCols = await q(`SELECT table_name || '.' || column_name FROM information_schema.column_privileges
    WHERE grantee = 'tradvoy_app' AND privilege_type = 'UPDATE' AND table_schema = 'app'
      AND column_name IN (${IDENTITY_COLUMNS.map((x) => `'${x}'`).join(",")}) ORDER BY 1`);
  if (idCols.length) problems.push(`tradvoy_app 能改身份 / 归属列：${idCols.join("、")}`);
  const del = await q(`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app'
    AND relname IN (${SOFT_DELETE_ONLY.map((x) => `'${x}'`).join(",")}) AND has_table_privilege('tradvoy_app', c.oid, 'DELETE')`);
  if (del.length) problems.push(`tradvoy_app 能硬删（应软删除）：${del.join("、")}`);
  const audit = await q("SELECT has_table_privilege('tradvoy_app', 'app.audit_log', 'UPDATE')::text");
  if (audit[0] === "true") problems.push("tradvoy_app 能改审计记录（应只追加）");

  const definers = (
    await c.query(`SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.prosecdef`)
  ).rows as { proname: string; owner: string; proconfig: string[] | null }[];
  for (const f of definers) {
    if (f.owner !== "tradvoy_auth") problems.push(`函数 ${f.proname}：SECURITY DEFINER 但主人是 ${f.owner}`);
    if (!f.proconfig?.some((x) => x.startsWith("search_path="))) problems.push(`函数 ${f.proname}：没固定 search_path`);
  }

  // 外键要有索引（以外键列为前缀），否则删父记录、按关联查都会全表扫。
  const fkNoIndex = await q(`
    SELECT conrelid::regclass::text || '(' || array_to_string(ARRAY(SELECT attname FROM pg_attribute WHERE attrelid = conrelid AND attnum = ANY(conkey)), ',') || ')'
    FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
    WHERE n.nspname = 'app' AND contype = 'f' AND NOT EXISTS (
      SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid
        AND (i.indkey::int2[])[0:array_length(k.conkey, 1) - 1] @> k.conkey AND (i.indkey::int2[])[0:array_length(k.conkey, 1) - 1] <@ k.conkey)`);
  if (fkNoIndex.length) problems.push(`外键缺索引：${fkNoIndex.join("、")}`);

  const policies = (await c.query("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'app'")).rows[0].n as number;
  return { ok: problems.length === 0, tables: tables.length, policies, problems };
}

// 运行时探针：以 tradvoy_app 身份、不设公司，查每张带公司编号的表必须 0 行。
export async function noTenantProbe(app: pg.Pool | pg.ClientBase): Promise<string[]> {
  const leaks: string[] = [];
  const tables = (
    await app.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'app' AND column_name = 'tenant_id'
      AND has_table_privilege(current_user, quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT')`)
  ).rows.map((r) => r.table_name as string);
  for (const t of [...tables, "tenants", "users"]) {
    const n = (await app.query(`SELECT count(*)::int AS n FROM app.${t}`)).rows[0].n as number;
    if (n > 0) leaks.push(`${t}：不设公司也读到 ${n} 行`);
  }
  return leaks;
}
