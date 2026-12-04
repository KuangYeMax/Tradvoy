import { SnapshotCount } from "./snapshot-count.ts";
// /v1/records/{对象}：六类记录共用一套列表 / 详情 / 新建 / 修改 / 删除 / 动态时间线接口（R-01/R-02/R-04/R-08/R-12）。
// 每类对象单独注册路由，OpenAPI 里各有自己的字段 schema。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { objectKeys, type ObjectKey } from "../../../shared/permissions.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { body, defineRoute, json, Ok, Paging, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import type { Deps } from "../deps.ts";
import { getRecord, getRecordForDetail, hideInvisibleRefs, labelsFor, listRecords, toApi } from "./repo.ts";
import { projectRecord, projectTimeline } from "./project.ts";
import { schemas } from "./schemas.ts";
import { registerOpportunityContacts } from "./opportunity-contacts.ts";
import { registerMore } from "./more-routes.ts";
import { IdParam, Labels, ListQuery } from "./query.ts";
import { viewFilter } from "./scope.ts";
import { deleteRecords } from "./bulk.ts";
import { createRecord, updateRecord } from "./service.ts";
import { visibleTaskCount } from "./task-count.ts";
import { findLeadDuplicates } from "./lead-duplicates.ts";
import { duplicateReasons } from "../../../shared/lead-duplicates.ts";

const TimelineEntry = z
  .object({
    id: z.number(),
    action: z.string(),
    actorId: z.string().nullable(),
    actorName: z.string().nullable(),
    changes: z.record(z.string(), z.unknown()),
    recordLabels: Labels.optional(),
    at: z.string(),
  })
  .openapi("TimelineEntry");

function register(app: OpenAPIHono<AppEnv>, db: Deps["db"], object: ObjectKey): void {
  const s = schemas[object];
  const tags = [`记录：${object}`];
  const base = `/v1/records/${object}`;
  const list = defineRoute({
    method: "get",
    path: base,
    tags,
    summary: "列表：服务端分页、排序、筛选",
    request: { query: ListQuery },
    responses: {
      200: json(z.object({ data: z.array(s.record), labels: Labels, meta: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }) })),
    },
  });
  const get = defineRoute({
    method: "get",
    path: `${base}/{id}`,
    tags,
    summary: "详情",
    request: {
      params: IdParam,
      ...(object === "leads" ? { query: z.object({ includeDuplicates: z.enum(["true"]).optional().describe("随详情返回最多五条重复线索") }) } : {}),
    },
    responses: {
      200: json(
        z.object({
          data: s.record,
          labels: Labels,
          relatedTaskCount: z.number().optional(),
          editable: z.boolean(),
          ...(object === "leads"
            ? {
                duplicates: z
                  .array(z.object({ id: z.uuid(), name: z.string(), company: z.string().nullable(), matched: z.array(z.enum(duplicateReasons)) }))
                  .max(5)
                  .optional(),
              }
            : {}),
        }),
      ),
    },
  });
  const create = defineRoute({
    method: "post",
    path: base,
    tags,
    summary: "新建",
    request: body(s.create),
    responses: { 201: json(z.object({ data: s.record })) },
  });
  const update = defineRoute({
    method: "patch",
    path: `${base}/{id}`,
    tags,
    summary: "修改（只传要改的字段）",
    request: { params: IdParam, ...body(s.update) },
    responses: { 200: json(z.object({ data: s.record })) },
  });
  const remove = defineRoute({
    method: "delete",
    path: `${base}/{id}`,
    tags,
    summary: "删除（放入回收站）",
    request: { params: IdParam },
    responses: { 200: json(Ok) },
  });
  const timeline = defineRoute({
    method: "get",
    path: `${base}/{id}/timeline`,
    tags,
    summary: "动态时间线：创建、字段变更（含旧值）等，倒序分页",
    request: { params: IdParam, query: Paging },
    responses: { 200: json(z.object({ data: z.array(TimelineEntry), meta: z.object({ page: z.number(), pageSize: z.number() }) })) },
  });

  const snapshotCount = object === "leads" ? new SnapshotCount() : undefined;
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const q = c.req.valid("query");
    const out = await inTenant(
      db,
      auth,
      async (trx) => {
        const { rows, total } = await listRecords(trx, auth, object, { ...q, mine: q.scope === "mine" }, snapshotCount);
        const labels = await labelsFor(trx, auth, object, rows);
        return {
          data: hideInvisibleRefs(object, rows, labels.records).map((r) => toApi(object, r)),
          labels,
          meta: { page: q.page, pageSize: q.pageSize, total },
        };
      },
      Boolean(snapshotCount) || object === "opportunities",
    );
    return c.json(out, 200);
  });
  app.openapi(get, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const includeDuplicates = object === "leads" && c.req.query("includeDuplicates") === "true";
    const out = await inTenant(
      db,
      auth,
      async (trx) => {
        const { row, allowed } = await getRecordForDetail(trx, auth, object, id);
        const labels = await labelsFor(trx, auth, object, [row]);
        const relatedTaskCount = await visibleTaskCount(trx, auth, object, id);
        return {
          data: toApi(object, hideInvisibleRefs(object, [row], labels.records!)[0]!),
          labels,
          relatedTaskCount,
          editable: allowed && (object !== "leads" || !row.converted_at),
          ...(includeDuplicates ? { duplicates: await findLeadDuplicates(trx, auth, row) } : {}),
        };
      },
      includeDuplicates,
    );
    if (includeDuplicates) c.header("Cache-Control", "no-store");
    return c.json(out, 200);
  });
  app.openapi(create, async (c) => {
    const auth = requireTenant(c);
    const data = await inTenant(db, auth, async (trx) => {
      const row = await createRecord(trx, auth, object, c.req.valid("json") as Record<string, unknown>, c.var.requestId);
      return projectRecord(trx, auth, object, row);
    });
    return c.json({ data }, 201);
  });
  app.openapi(update, async (c) => {
    const auth = requireTenant(c);
    const data = await inTenant(db, auth, async (trx) => {
      const row = await updateRecord(trx, auth, object, c.req.valid("param").id, c.req.valid("json") as Record<string, unknown>, c.var.requestId);
      return projectRecord(trx, auth, object, row);
    });
    return c.json({ data }, 200);
  });
  app.openapi(remove, async (c) => {
    const auth = requireTenant(c);
    await inTenant(db, auth, (trx) => deleteRecords(trx, auth, object, [c.req.valid("param").id], c.var.requestId));
    return c.json({ ok: true as const }, 200);
  });
  app.openapi(timeline, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { page, pageSize } = c.req.valid("query");
    const rows = await inTenant(db, auth, async (trx) => {
      await getRecord(trx, object, id, viewFilter(auth, object) as never);
      const auditRows = await trx
        .selectFrom("app.audit_log as a")
        .leftJoin("app.users as u", "u.id", "a.actor_id")
        .select(["a.id", "a.action", "a.actor_id", "u.name", "a.changes", "a.at"])
        .where("a.object", "=", object)
        .where("a.record_id", "=", id)
        .orderBy("a.at", "desc")
        .orderBy("a.id", "desc")
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute();
      return projectTimeline(trx, auth, object, auditRows);
    });
    return c.json(
      {
        data: rows.map((r) => ({
          id: r.id,
          action: r.action,
          actorId: r.actor_id,
          actorName: r.name,
          changes: r.changes,
          recordLabels: r.recordLabels,
          at: new Date(r.at).toISOString(),
        })),
        meta: { page, pageSize },
      },
      200,
    );
  });
}

export function recordRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  for (const object of objectKeys) {
    if (object === "approvals") continue; // 审批在 M2 做，且公司开关默认关（AP-14）：此前不暴露接口
    if (object === "opportunities") registerOpportunityContacts(app, db);
    registerMore(app, db, object); // /groups、/bulk 要在 /{id} 之前注册
    register(app, db, object);
  }
}
