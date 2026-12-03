// 连接池：应用一律用 tradvoy_app 连接（受行级安全约束）；超级用户连接只给迁移和测试准备数据用。
import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";
import { config } from "../config.ts";
import type { DB } from "./schema.ts";

pg.types.setTypeParser(1700, (v) => v); // numeric 保持字符串，避免金额精度丢失
pg.types.setTypeParser(20, (v) => Number(v)); // bigint 计数转数字
pg.types.setTypeParser(1082, (v) => v); // date 保持 YYYY-MM-DD，不按服务器时区折算（否则东八区会差一天）

pg.types.setTypeParser(1082, (v) => v); // date 保留日历日期，不转为本地零点的时间戳

export function appPool(database = config.pg.database, max = 20): pg.Pool {
  return new pg.Pool({
    host: config.pg.host,
    port: config.pg.port,
    database,
    user: "tradvoy_app",
    password: config.pg.appPassword(),
    max,
    idleTimeoutMillis: 30_000,
  });
}

export function adminClient(database = config.pg.database): pg.Client {
  return new pg.Client({
    host: config.pg.host,
    port: config.pg.port,
    database,
    user: config.pg.superuser,
    password: config.pg.superPassword,
  });
}

export function kyselyFor(pool: pg.Pool): Kysely<DB> {
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
