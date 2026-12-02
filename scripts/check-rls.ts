// pnpm check:rls：对已迁移的库做行级安全体检；有问题就非零退出（CI 门禁）。
import { config } from "../server/config.ts";
import { adminClient, appPool } from "../server/db/pool.ts";
import { migrate } from "./migrate.ts";
import { noTenantProbe, rlsReport } from "./lib-rls-check.ts";

const database = process.argv[2] ?? config.pg.testDatabase;
await migrate(database, true);
const admin = adminClient(database);
await admin.connect();
const report = await rlsReport(admin);
await admin.end();
const pool = appPool(database, 1);
const leaks = await noTenantProbe(pool);
await pool.end();
const problems = [...report.problems, ...leaks];
console.log(`行级安全体检：${report.tables} 张表，${report.policies} 条策略`);
if (problems.length) {
  for (const p of problems) console.error("✗", p);
  process.exit(1);
}
console.log("✓ 全部通过");
