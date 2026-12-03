// 进程入口：起 HTTP 服务，同时托管前端构建产物（dist/web）。
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.ts";
import { config } from "./config.ts";
import { appPool, kyselyFor } from "./db/pool.ts";
import { startLoginSweeper } from "./http/limits.ts";
import { logger } from "./http/logger.ts";

const pool = appPool(config.pg.database, Number(process.env.TV_PG_POOL ?? 30));
const db = kyselyFor(pool);
const app = buildApp(db);

const webDir = resolve(config.root, "dist/web");
if (existsSync(webDir)) {
  const indexHtml = readFileSync(resolve(webDir, "index.html"), "utf8");
  app.use("/assets/*", serveStatic({ root: "dist/web" }));
  app.use("/fonts/*", serveStatic({ root: "dist/web" }));
  app.get("*", (c) => (c.req.path.startsWith("/v1/") ? c.notFound() : c.html(indexHtml)));
}

const stopSweeper = startLoginSweeper(db, logger);

const server = serve({ fetch: app.fetch, port: config.port, hostname: process.env.TV_HOST ?? "127.0.0.1" }, (info) =>
  logger.info({ port: info.port }, "Tradvoy 已启动"),
);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopSweeper();
    server.close();
    void db.destroy().then(() => process.exit(0));
  });
}
