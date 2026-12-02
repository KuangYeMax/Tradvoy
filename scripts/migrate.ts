// 迁移：超级用户按文件名顺序执行 db/migrations/*.sql，每个文件一个事务，只跑一次。
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "../server/config.ts";
import { adminClient } from "../server/db/pool.ts";

export async function migrate(database = config.pg.database, quiet = false): Promise<void> {
  const c = adminClient(database);
  await c.connect();
  try {
    await c.query("CREATE TABLE IF NOT EXISTS public.schema_migrations(name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await c.query<{ name: string }>("SELECT name FROM public.schema_migrations")).rows.map((r) => r.name));
    const dir = resolve(config.root, "db/migrations");
    for (const f of readdirSync(dir)
      .filter((x) => x.endsWith(".sql"))
      .sort()) {
      if (done.has(f)) continue;
      await c.query("BEGIN");
      try {
        await c.query(readFileSync(resolve(dir, f), "utf8"));
        await c.query("RESET ROLE");
        await c.query("INSERT INTO public.schema_migrations(name) VALUES ($1)", [f]);
        await c.query("COMMIT");
        if (!quiet) console.log("迁移完成", f);
      } catch (e) {
        await c.query("ROLLBACK");
        throw new Error(`迁移 ${f} 失败：${(e as Error).message}`, { cause: e });
      }
    }
    const pw = config.pg.appPassword().replace(/'/g, "''");
    await c.query(`ALTER ROLE tradvoy_app PASSWORD '${pw}'`);
  } finally {
    await c.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate(process.argv[2]).catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}
