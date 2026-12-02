// 健康检查：进程活着且数据库能连上。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import type { AppEnv } from "../../http/env.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import type { Deps } from "../deps.ts";

const health = defineRoute({
  method: "get",
  path: "/v1/health",
  tags: ["系统"],
  public: true,
  summary: "健康检查",
  responses: { 200: json(z.object({ ok: z.boolean(), version: z.string() }).openapi("Health")) },
});

export function healthRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(health, async (c) => {
    await sql`SELECT 1`.execute(db);
    return c.json({ ok: true, version: "0.1.0" }, 200);
  });
}
