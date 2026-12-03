// pnpm seed：给开发库灌基础账号和公司（见 scripts/fixtures.ts）。
import { config } from "../server/config.ts";
import { adminClient } from "../server/db/pool.ts";
import { DEMO_PASSWORD, ensureFixtures } from "./fixtures.ts";
import { migrate } from "./migrate.ts";

const database = process.argv[2] ?? config.pg.database;
await migrate(database, true);
const c = adminClient(database);
await c.connect();
const f = await ensureFixtures(c);
await c.end();
console.log(`已准备：平台管理员 ${f.platformAdmin.email}；每家公司 admin.a / manager.a / representative.a @tradvoy.local（b 同理），密码 ${DEMO_PASSWORD}`);
