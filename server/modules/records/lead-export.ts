import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import { hasCapability, objectPermission } from "../../../shared/permissions.ts";
import { inTenant } from "../../db/tx.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { defineRoute, ErrorSchema, z } from "../../http/openapi.ts";
import type { Deps } from "../deps.ts";
import { csvDownload, csvLine } from "./csv.ts";
import { RecordFilters } from "./query.ts";
import { exportLeadBatch } from "./repo.ts";

// 第一版只含已有标准业务字段；不输出系统、审计、关联对象明细或权限尚未核实的自定义字段。
const fields = objects.leads.fields.filter((f) => !f.relation && f.type !== "user");
const columns = fields.map((f) => f.column);
const route = defineRoute({
  method: "get",
  path: "/v1/records/leads/export",
  tags: ["记录：leads"],
  summary: "按筛选和权限导出线索标准业务字段（CSV，最多 32 MiB）",
  request: { query: RecordFilters },
  responses: {
    200: { description: "UTF-8 CSV", content: { "text/csv": { schema: z.string() } } },
    408: { description: "导出超时，可缩小筛选范围后重试", content: { "application/json": { schema: ErrorSchema } } },
    429: { description: "导出服务正忙，可稍后重试", content: { "application/json": { schema: ErrorSchema } } },
    413: { description: "导出结果超过大小限制，可缩小筛选范围后重试", content: { "application/json": { schema: ErrorSchema } } },
  },
});

export function registerLeadExport(app: OpenAPIHono<AppEnv>, db: Deps["db"]): void {
  app.openapi(route, async (c) => {
    const auth = requireTenant(c);
    if (!hasCapability(auth.permissions, "export") || objectPermission(auth.permissions, "leads").view === "none") throw new AppError("FORBIDDEN");
    const q = c.req.valid("query");
    const signal = c.req.raw.signal;
    try {
      return (await csvDownload(signal, async (append) => {
        await inTenant(
          db,
          auth,
          async (trx) => {
            await sql`SET LOCAL statement_timeout = '10s'`.execute(trx);
            await append("\uFEFF" + csvLine(fields.map((f) => f.key)));
            let after: string | undefined;
            for (;;) {
              signal.throwIfAborted();
              const rows = await exportLeadBatch(trx, auth, { ...q, mine: q.scope === "mine" }, columns, after);
              if (!rows.length) break;
              await append(rows.map((row) => csvLine(columns.map((column) => row[column]))).join(""));
              after = rows.at(-1)!.id;
            }
          },
          true,
        );
      })) as never;
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "57014" && !signal.aborted) throw new AppError("EXPORT_TIMEOUT");
      throw error;
    }
  });
}
