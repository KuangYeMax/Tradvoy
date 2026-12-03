import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { csvName, csvObjects, type CsvObject } from "../../../shared/csv-export.ts";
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
import { exportRecordBatch, visibleNames } from "./repo.ts";

// 第一版只含已有标准业务字段；不输出系统、审计、关联对象明细或权限尚未核实的自定义字段。
const hasCompanyLink = (object: CsvObject) => object === "contacts" || object === "opportunities";
const exportFields = (object: CsvObject) =>
  objects[object].fields.filter((f) => f.type !== "user" && (!f.relation || (hasCompanyLink(object) && f.key === "companyId")));

const name: Record<CsvObject, string> = { leads: "线索", companies: "公司", contacts: "联系人", opportunities: "商机" };
const csvRoute = (object: CsvObject) =>
  defineRoute({
    method: "get",
    path: `/v1/records/${object}/export`,
    tags: [`记录：${object}`],
    summary: `按筛选和权限导出${name[object]}标准业务字段（CSV，最多 32 MiB）`,
    request: { query: RecordFilters },
    responses: {
      200: { description: "UTF-8 CSV", content: { "text/csv": { schema: z.string() } } },
      408: { description: "导出超时，可缩小筛选范围后重试", content: { "application/json": { schema: ErrorSchema } } },
      429: { description: "导出服务正忙，可稍后重试", content: { "application/json": { schema: ErrorSchema } } },
      413: { description: "导出结果超过大小限制，可缩小筛选范围后重试", content: { "application/json": { schema: ErrorSchema } } },
    },
  });

export function registerRecordExport(app: OpenAPIHono<AppEnv>, db: Deps["db"]): void {
  for (const object of csvObjects) registerExport(app, db, object);
}

function registerExport(app: OpenAPIHono<AppEnv>, db: Deps["db"], object: CsvObject) {
  const fields = exportFields(object);
  const columns = fields.map((f) => f.column);
  const header = "\uFEFF" + csvLine(fields.map((f) => f.key));
  app.openapi(csvRoute(object), async (c) => {
    const auth = requireTenant(c);
    if (!hasCapability(auth.permissions, "export") || objectPermission(auth.permissions, object).view === "none") throw new AppError("FORBIDDEN");
    const q = c.req.valid("query");
    const signal = c.req.raw.signal;
    try {
      return (await csvDownload(
        signal,
        async (append) => {
          await inTenant(
            db,
            auth,
            async (trx) => {
              await sql`SET LOCAL statement_timeout = '10s'`.execute(trx);
              await append(header);
              let after: string | undefined;
              for (;;) {
                signal.throwIfAborted();
                const rows = await exportRecordBatch(trx, auth, object, { ...q, mine: q.scope === "mine" }, columns, after);
                if (!rows.length) break;
                // 与列表同样按目标公司权限裁剪引用。整批只查一次，文件只输出可见的编号，不输出关联名称。
                if (hasCompanyLink(object)) {
                  const ids = [...new Set(rows.map((row) => row.company_id).filter((id): id is string => typeof id === "string"))];
                  const visible = await visibleNames(trx, auth, "companies", ids);
                  for (const row of rows) {
                    if (typeof row.company_id !== "string" || !Object.hasOwn(visible, row.company_id)) row.company_id = null;
                  }
                }
                await append(rows.map((row) => csvLine(columns.map((column) => row[column]))).join(""));
                after = rows.at(-1)!.id;
              }
            },
            true,
          );
        },
        csvName(object),
      )) as never;
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "57014" && !signal.aborted) throw new AppError("EXPORT_TIMEOUT");
      throw error;
    }
  });
}
