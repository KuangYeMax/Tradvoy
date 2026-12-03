// 测试前把测试库重建到最新迁移（只动 tradvoy_test）。
import { config } from "../server/config.ts";
import { adminClient } from "../server/db/pool.ts";
import { migrate } from "../scripts/migrate.ts";

export default async function setup(): Promise<void> {
  const db = config.pg.testDatabase;
  if (!db.startsWith("tradvoy_")) throw new Error(`测试库名必须以 tradvoy_ 开头：${db}`);
  const c = adminClient("postgres");
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${db}`);
  await c.end();
  await migrate(db, true);
}
