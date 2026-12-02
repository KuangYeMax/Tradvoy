// 数据规则（P-10）：默认访问 / 共享 / 限制三类，管理员维护。保存时带版本号，别人先改过就 409（RULE_VERSION_CONFLICT）。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { condProblem, MAX_SCOPE_VALUES, ruleKinds, ruleOps, type Cond, type DataRule, type RuleScope } from "../../../shared/data-rules.ts";
import { objectKeys, type ObjectKey } from "../../../shared/permissions.ts";
import { requireAdmin } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, pageOf, Paging, z } from "../../http/openapi.ts";
import { inTenant, type Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { allocateSlot, replaceSubjects, subjectColumns } from "./subjects.ts";

const tags = ["用户与角色"];
const Scope = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("all") }),
    z.object({ type: z.literal("own") }),
    z.object({ type: z.literal("created") }),
    z.object({ type: z.literal("ids"), ids: z.array(z.uuid()).max(MAX_SCOPE_VALUES) }),
    z.object({ type: z.literal("filter"), filter: z.unknown().describe("条件：{all:[…]} / {any:[…]} / {field, op, value}，见 shared/data-rules.ts") }),
  ])
  .openapi("DataRuleScope");
const Ops = z.partialRecord(z.enum(ruleOps), Scope);
const Fields = {
  kind: z.enum(ruleKinds),
  name: z.string().trim().min(1).max(60),
  object: z.enum(objectKeys),
  userIds: z.array(z.uuid()).max(200),
  roleIds: z.array(z.uuid()).max(50),
  ops: Ops,
  enabled: z.boolean(),
};
const Rule = z.object({ id: z.string(), key: z.string(), ...Fields, version: z.number(), updatedAt: z.string() }).openapi("DataRule");
const IdParam = z.object({ id: z.uuid() });

const list = defineRoute({
  method: "get",
  path: "/v1/data-rules",
  tags,
  summary: "数据规则列表（P-10）",
  request: { query: Paging },
  responses: { 200: json(pageOf(Rule, "DataRulePage")) },
});
const create = defineRoute({
  method: "post",
  path: "/v1/data-rules",
  tags,
  summary: "新建数据规则：名称、标识、对象、适用的人 / 角色、各操作范围",
  request: body(z.object({ key: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), ...Fields, enabled: z.boolean().default(true) })),
  responses: { 201: json(z.object({ id: z.string(), version: z.number() })) },
});
const update = defineRoute({
  method: "patch",
  path: "/v1/data-rules/{id}",
  tags,
  summary: "改数据规则；必须带读到的 version，别人改过就 409",
  request: { params: IdParam, ...body(z.object({ version: z.number().int(), ...partial(Fields) })) },
  responses: { 200: json(z.object({ version: z.number() })) },
});
const remove = defineRoute({
  method: "delete",
  path: "/v1/data-rules/{id}",
  tags,
  summary: "删除数据规则",
  request: { params: IdParam },
  responses: { 200: json(Ok) },
});

function partial<T extends Record<string, z.ZodType>>(o: T): { [K in keyof T]: z.ZodOptional<T[K]> } {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.optional()])) as never;
}

const bad = (path: string, message: string) => new AppError("VALIDATION_FAILED", {}, [{ path, message }]);

/** 条件字段白名单、适用的人 / 角色都在本公司、至少给一项操作。 */
async function validate(trx: Trx, object: ObjectKey, ops: Partial<Record<string, RuleScope>>, userIds: string[], roleIds: string[]) {
  if (!Object.keys(ops).length) throw bad("ops", "至少设置一项操作的范围");
  for (const [op, s] of Object.entries(ops))
    if (s?.type === "filter") {
      const p = condProblem(object, s.filter as Cond);
      if (p) throw bad(`ops.${op}.filter`, p);
    }
  if (!userIds.length && !roleIds.length) throw bad("userIds", "至少选一个成员或角色");
  if (userIds.length) {
    const n = await trx
      .selectFrom("app.memberships")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("user_id", "in", userIds)
      .executeTakeFirstOrThrow();
    if (Number(n.n) !== new Set(userIds).size) throw new AppError("REFERENCE_INVALID", { field: "userIds" });
  }
  if (roleIds.length) {
    const n = await trx
      .selectFrom("app.roles")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("id", "in", roleIds)
      .executeTakeFirstOrThrow();
    if (Number(n.n) !== new Set(roleIds).size) throw new AppError("REFERENCE_INVALID", { field: "roleIds" });
  }
}

export function dataRuleRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  app.openapi(list, async (c) => {
    const auth = requireAdmin(c);
    const { page, pageSize } = c.req.valid("query");
    const { rows, total } = await inTenant(db, auth, async (trx) => {
      const set = trx.selectFrom("app.data_rules").where("tenant_id", "=", auth.tenantId);
      // 先比较页号，避免极大页码传给数据库 OFFSET。
      const count = Number((await set.select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow()).n);
      const items =
        page > Math.ceil(count / pageSize)
          ? []
          : await set
              .selectAll("app.data_rules")
              .select(subjectColumns)
              .orderBy("kind")
              .orderBy("created_at")
              .orderBy("id")
              .limit(pageSize)
              .offset((page - 1) * pageSize)
              .execute();
      return { rows: items, total: count };
    });
    return c.json(
      {
        data: rows.map((r) => ({
          id: r.id,
          key: r.key,
          kind: r.kind as DataRule["kind"],
          name: r.name,
          object: r.object as ObjectKey,
          userIds: r.user_ids,
          roleIds: r.role_ids,
          ops: r.ops as z.infer<typeof Ops>,
          enabled: r.enabled,
          version: r.version,
          updatedAt: new Date(r.updated_at).toISOString(),
        })),
        meta: { page, pageSize, total },
      },
      200,
    );
  });

  app.openapi(create, async (c) => {
    const auth = requireAdmin(c);
    const v = c.req.valid("json");
    const r = await inTenant(db, auth, async (trx) => {
      await validate(trx, v.object, v.ops as Partial<Record<string, RuleScope>>, v.userIds, v.roleIds);
      const slot = await allocateSlot(trx, auth.tenantId);
      const row = await trx
        .insertInto("app.data_rules")
        .values({
          tenant_id: auth.tenantId,
          key: v.key,
          kind: v.kind,
          name: v.name,
          object: v.object,
          slot,
          ops: JSON.stringify(v.ops),
          enabled: v.enabled,
          created_by: auth.userId,
        })
        .returning(["id", "version"])
        .executeTakeFirstOrThrow();
      await replaceSubjects(trx, auth.tenantId, row.id, v.userIds, v.roleIds);
      await audit(trx, auth, { action: "dataRule.create", object: "data_rules", recordId: row.id, changes: v }, c.var.requestId);
      return row;
    });
    return c.json(r, 201);
  });

  app.openapi(update, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    const { version, ...v } = c.req.valid("json");
    const r = await inTenant(db, auth, async (trx) => {
      const before = await trx
        .selectFrom("app.data_rules")
        .selectAll("app.data_rules")
        .select(subjectColumns)
        .where("id", "=", id)
        .forUpdate()
        .executeTakeFirst();
      if (!before) throw new AppError("NOT_FOUND");
      if (before.version !== version) throw new AppError("RULE_VERSION_CONFLICT");
      const object = (v.object ?? before.object) as ObjectKey;
      await validate(trx, object, (v.ops ?? before.ops) as Partial<Record<string, RuleScope>>, v.userIds ?? before.user_ids, v.roleIds ?? before.role_ids);
      const row = await trx
        .updateTable("app.data_rules")
        .set({
          ...(v.kind ? { kind: v.kind } : {}),
          ...(v.name ? { name: v.name } : {}),
          ...(v.object ? { object: v.object } : {}),
          ...(v.ops ? { ops: JSON.stringify(v.ops) } : {}),
          ...(v.enabled !== undefined ? { enabled: v.enabled } : {}),
          version: before.version + 1,
        })
        .where("id", "=", id)
        .returning("version")
        .executeTakeFirstOrThrow();
      await replaceSubjects(trx, auth.tenantId, id, v.userIds, v.roleIds);
      await audit(trx, auth, { action: "dataRule.update", object: "data_rules", recordId: id, changes: { before, after: v } }, c.var.requestId);
      return row;
    });
    return c.json(r, 200);
  });

  app.openapi(remove, async (c) => {
    const auth = requireAdmin(c);
    const { id } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      const gone = await trx.deleteFrom("app.data_rules").where("id", "=", id).returningAll().executeTakeFirst();
      if (!gone) throw new AppError("NOT_FOUND");
      await audit(trx, auth, { action: "dataRule.delete", object: "data_rules", recordId: id, changes: { before: gone } }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 200);
  });
}
