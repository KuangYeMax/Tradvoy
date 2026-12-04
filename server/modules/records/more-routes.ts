// /v1/records/{对象} 的附加接口：分组计数（看板列头、列表分组）、批量修改 / 删除（DQ-04 底层）、评论（R-09 第一版：写、看、本人删）。
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, Paging, z } from "../../http/openapi.ts";
import { inTenant } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { IdParam, Labels, ListQuery } from "./query.ts";
import { objects } from "../../../shared/objects.ts";
import { getRecord, groupRecords, visibleNames } from "./repo.ts";
import { schemas } from "./schemas.ts";
import { viewFilter } from "./scope.ts";
import { bulkUpdate, deleteRecords } from "./bulk.ts";
import { previewOpportunityCompanyChange } from "./company-relationships.ts";
import { duplicateReasons } from "../../../shared/lead-duplicates.ts";
import { findLeadDuplicates } from "./lead-duplicates.ts";

const GroupQuery = ListQuery.omit({ page: true, pageSize: true, sort: true }).extend({
  by: z.string().max(40).describe("分组字段，如 statusId、stageId、ownerId、source"),
});
const GroupAmount = z.object({ currency: z.string().nullable(), amount: z.string() }).openapi("RecordGroupAmount");
const Group = z
  .object({
    value: z.string().nullable(),
    count: z.number(),
    amounts: z.array(GroupAmount).optional().describe("商机：按币种分别合计（不同币种不相加）"),
  })
  .openapi("RecordGroup");
export const Comment = z
  .object({ id: z.string(), body: z.string(), createdBy: z.string(), authorName: z.string(), createdAt: z.string(), updatedAt: z.string() })
  .openapi("Comment");

export function registerMore(app: OpenAPIHono<AppEnv>, db: Deps["db"], object: ObjectKey): void {
  const tags = [`记录：${object}`];
  const base = `/v1/records/${object}`;

  const groups = defineRoute({
    method: "get",
    path: `${base}/groups`,
    tags,
    summary: "按字段分组计数（筛选条件同列表）；商机附金额合计",
    request: { query: GroupQuery },
    responses: { 200: json(z.object({ data: z.array(Group), labels: Labels })) },
  });
  app.openapi(groups, async (c) => {
    const auth = requireTenant(c);
    const { by, ...q } = c.req.valid("query");
    const data = await inTenant(
      db,
      auth,
      async (trx) => {
        const rows = await groupRecords(trx, auth, object, by, { ...q, mine: q.scope === "mine" });
        const ids = rows.map((r) => r.value).filter((v): v is string => !!v && /^[0-9a-f-]{36}$/.test(v));
        const labels: Record<string, Record<string, string>> = { users: {}, options: {}, records: {} };
        const field = objects[object].fields.find((f) => f.key === by);
        if (field?.relation) labels.records = await visibleNames(trx, auth, field.relation, ids);
        if (ids.length && field?.type === "option") {
          for (const r of await trx.selectFrom("app.options").select(["id", "label", "key"]).where("id", "in", ids).execute())
            labels.options![r.id] = r.label || r.key;
        }
        if (ids.length && (field?.type === "user" || by === "ownerId")) {
          for (const r of await trx.selectFrom("app.users").select(["id", "name"]).where("id", "in", ids).execute()) labels.users![r.id] = r.name;
        }
        return { data: rows, labels };
      },
      object === "opportunities",
    );
    return c.json(data, 200);
  });

  if (object === "leads") {
    const duplicates = defineRoute({
      method: "get",
      path: `${base}/{id}/duplicates`,
      tags,
      summary: "查看本公司且自己可见的最多五条待处理重复线索及命中理由",
      request: { params: IdParam },
      responses: {
        200: json(
          z.object({
            data: z.array(z.object({ id: z.uuid(), name: z.string(), company: z.string().nullable(), matched: z.array(z.enum(duplicateReasons)) })).max(5),
          }),
        ),
      },
    });
    app.openapi(duplicates, async (c) => {
      const auth = requireTenant(c);
      const { id } = c.req.valid("param");
      const data = await inTenant(db, auth, (trx) => findLeadDuplicates(trx, auth, id), true);
      c.header("Cache-Control", "no-store");
      return c.json({ data }, 200);
    });
  }

  if (object === "opportunities") {
    const companyChange = defineRoute({
      method: "get",
      path: `${base}/{id}/company-change`,
      tags,
      summary: "换所属公司前查看当前用户可见的原公司联系人名单",
      request: { params: IdParam },
      responses: { 200: json(z.object({ names: z.array(z.string()), truncated: z.boolean() })) },
    });
    app.openapi(companyChange, async (c) => {
      const auth = requireTenant(c);
      const { id } = c.req.valid("param");
      return c.json(await inTenant(db, auth, (trx) => previewOpportunityCompanyChange(trx, auth, id), true), 200);
    });
  }

  const bulk = defineRoute({
    method: "post",
    path: `${base}/bulk`,
    tags,
    summary: "批量修改或删除（一次最多 500 条，整批一个事务、集合式查询：任一条没权限或不合法则全部不改；删除照各对象规则；自定义字段不能批量改）",
    request: body(
      z
        .object({ ids: z.array(z.uuid()).min(1).max(500), action: z.enum(["update", "delete"]), patch: schemas[object].update.optional() })
        .openapi(`${object}Bulk`),
    ),
    responses: { 200: json(z.object({ ok: z.literal(true), count: z.number() })) },
  });
  app.openapi(bulk, async (c) => {
    const auth = requireTenant(c);
    const { ids, action, patch } = c.req.valid("json");
    if (action === "update" && (!patch || !Object.keys(patch).length))
      throw new AppError("VALIDATION_FAILED", {}, [{ path: "patch", message: "批量修改要给出改什么" }]);
    const unique = [...new Set(ids)];
    await inTenant(db, auth, (trx) =>
      action === "delete"
        ? deleteRecords(trx, auth, object, unique, c.var.requestId)
        : bulkUpdate(trx, auth, object, unique, patch as Record<string, unknown>, c.var.requestId),
    );
    return c.json({ ok: true as const, count: unique.length }, 200);
  });

  const listComments = defineRoute({
    method: "get",
    path: `${base}/{id}/comments`,
    tags,
    summary: "评论列表（倒序分页）",
    request: { params: IdParam, query: Paging },
    responses: { 200: json(z.object({ data: z.array(Comment) })) },
  });
  app.openapi(listComments, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { page, pageSize } = c.req.valid("query");
    const rows = await inTenant(db, auth, async (trx) => {
      await getRecord(trx, object, id, viewFilter(auth, object) as never);
      return trx
        .selectFrom("app.comments as m")
        .innerJoin("app.users as u", "u.id", "m.created_by")
        .select(["m.id", "m.body", "m.created_by", "u.name", "m.created_at", "m.updated_at"])
        .where("m.object", "=", object)
        .where("m.record_id", "=", id)
        .where("m.deleted_at", "is", null)
        .orderBy("m.created_at", "desc")
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute();
    });
    const data = rows.map((r) => ({
      id: r.id,
      body: r.body,
      createdBy: r.created_by,
      authorName: r.name,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
    return c.json({ data }, 200);
  });

  const addComment = defineRoute({
    method: "post",
    path: `${base}/{id}/comments`,
    tags,
    summary: "写评论（能看到这条记录就能评论）",
    request: { params: IdParam, ...body(z.object({ body: z.string().trim().min(1).max(20000) })) },
    responses: { 201: json(z.object({ data: Comment })) },
  });
  app.openapi(addComment, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const text = c.req.valid("json").body;
    const data = await inTenant(db, auth, async (trx) => {
      await getRecord(trx, object, id, viewFilter(auth, object) as never);
      const r = await trx
        .insertInto("app.comments")
        .values({ tenant_id: auth.tenantId, object, record_id: id, body: text, created_by: auth.userId })
        .returning(["id", "body", "created_by", "created_at", "updated_at"])
        .executeTakeFirstOrThrow();
      const me = await trx.selectFrom("app.users").select("name").where("id", "=", auth.userId).executeTakeFirstOrThrow();
      await audit(trx, auth, { action: "comment.create", object, recordId: id, changes: { commentId: r.id } }, c.var.requestId);
      return {
        id: r.id,
        body: r.body,
        createdBy: r.created_by,
        authorName: me.name,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      };
    });
    return c.json({ data }, 201);
  });

  const removeComment = defineRoute({
    method: "delete",
    path: `${base}/{id}/comments/{commentId}`,
    tags,
    summary: "删除本人的评论",
    request: { params: IdParam.extend({ commentId: z.uuid() }) },
    responses: { 200: json(Ok) },
  });
  app.openapi(removeComment, async (c) => {
    const auth = requireTenant(c);
    const { id, commentId } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      // 和读取、新建评论同样先校验主记录；锁定到事务结束，避免期间换负责人或删除。
      await getRecord(trx, object, id, viewFilter(auth, object) as never, true);
      const r = await trx
        .updateTable("app.comments")
        .set({ deleted_at: new Date() })
        .where("id", "=", commentId)
        .where("object", "=", object)
        .where("record_id", "=", id)
        .where("created_by", "=", auth.userId)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw new AppError("NOT_FOUND");
      await audit(trx, auth, { action: "comment.delete", object, recordId: id, changes: { commentId } }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });
}
