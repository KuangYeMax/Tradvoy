// 记录范围（P-08/P-10/P-12）：权限在服务端生效，列表、详情、改、删都按当前人的角色和数据规则裁剪。
// 最终范围 =（角色范围 ∪ 默认访问 ∪ 共享）∩ 每条限制规则，合成见 shared/data-rules.ts；全部记录操作使用这里的 SQL 条件，不复制数据库字段的比较语义。
import { sql, type Expression, type ExpressionBuilder, type SqlBool } from "kysely";
import { conditionField, effective, summarizeEffective, type Cond, type DataRule, type RuleOp, type RuleScope } from "../../../shared/data-rules.ts";
import { objectPermission, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EB = ExpressionBuilder<any, any>;

/** 规则在 inTenant 开头按当前人加载；没加载就判定是程序错误，宁可拒绝也不放宽（限制规则不能被漏掉）。 */
function rulesOf(auth: Auth): DataRule[] {
  if (auth.permissions.admin) return [];
  if (!auth.rules) throw new AppError("INTERNAL");
  return auth.rules;
}

// 列表的大范围邮箱比较先走现有等值索引。只对候选行做原生 citext 判定，
// 用同一个 SQL 快照的 ID 集合筛列表/计数，不缓存主体或权限结果。
function leadEmailListExpr(c: Extract<Cond, { field: string }>, tenantId: string): Expression<SqlBool> | undefined {
  if (c.op !== "eq" && c.op !== "neq" && c.op !== "in") return;
  const values = (c.op === "in" ? c.value : [c.value]) as string[];
  if (!values.length) return sql<SqlBool>`false`;
  const matching = sql<SqlBool>`"app"."leads"."id" IN (
    SELECT candidate.id
    FROM app.leads AS candidate
    WHERE candidate.tenant_id = ${tenantId}
      AND candidate.deleted_at IS NULL
      AND candidate.rule_email_key IS NOT NULL
      AND candidate.rule_email_key IN (${sql.join(values.map((value) => sql`app.lead_rule_email_key(${value}::text)`))})
      AND candidate.email IS NOT NULL
      AND candidate.email IN (${sql.join(values)})
      AND candidate.email <> ''
  )`;
  return c.op === "neq" ? sql<SqlBool>`NOT (${matching})` : matching;
}

function condExpr(eb: EB, object: ObjectKey, c: Cond, leadListTenant?: string): Expression<SqlBool> {
  if ("all" in c) return eb.and(c.all.map((x) => condExpr(eb, object, x, leadListTenant)));
  if ("any" in c) return eb.or(c.any.map((x) => condExpr(eb, object, x, leadListTenant)));
  if (leadListTenant && c.field === "email") {
    const optimized = leadEmailListExpr(c, leadListTenant);
    if (optimized) return optimized;
  }
  if (leadListTenant && c.field === "city" && (c.op === "empty" || c.op === "notEmpty"))
    return c.op === "empty" ? sql<SqlBool>`NOT "rule_city_present"` : sql<SqlBool>`"rule_city_present"`;
  const field = conditionField(object, c.field)!;
  const col = sql.ref(field.column);
  const empty = field.kind === "text" ? sql<SqlBool>`(${col} IS NULL OR ${col} = '')` : sql<SqlBool>`${col} IS NULL`;
  switch (c.op) {
    case "eq":
      return sql<SqlBool>`(NOT ${empty} AND ${col} = ${c.value})`;
    case "neq":
      return sql<SqlBool>`(${empty} OR ${col} <> ${c.value})`;
    case "in": {
      const vals = c.value as (string | boolean)[];
      return vals.length ? sql<SqlBool>`(NOT ${empty} AND ${col} IN (${sql.join(vals)}))` : sql<SqlBool>`false`;
    }
    case "empty":
      return empty;
    case "notEmpty":
      return sql<SqlBool>`NOT ${empty}`;
  }
}

function scopeExpr(eb: EB, object: ObjectKey, s: RuleScope, userId: string, leadListTenant?: string): Expression<SqlBool> {
  switch (s.type) {
    case "all":
      return sql<SqlBool>`true`;
    case "own":
      return eb("owner_id", "=", userId);
    case "created":
      return eb("created_by", "=", userId);
    case "ids":
      return s.ids.length ? (leadListTenant ? sql<SqlBool>`"id" = ANY(${s.ids}::uuid[])` : eb("id", "in", s.ids)) : sql<SqlBool>`false`;
    case "filter":
      return condExpr(eb, object, s.filter, leadListTenant);
  }
}

/** 某操作的 SQL 范围条件；完全不能做时直接拒绝。 */
export function opFilter(auth: Auth, object: ObjectKey, op: RuleOp, invisible: "reject" | "empty" = "reject", forList = false) {
  const e = effective(auth.permissions, rulesOf(auth), object, op);
  if (!e.allowed) {
    if (invisible === "empty") return () => sql<SqlBool>`false`;
    throw new AppError("FORBIDDEN");
  }
  const leadListTenant = forList && object === "leads" && op === "view" ? (auth.tenantId ?? undefined) : undefined;
  return (eb: EB) => {
    const grants = [...(e.base ? [e.base] : []), ...e.grants.map((g) => g.scope)];
    const limits = e.limits.map((l) => scopeExpr(eb, object, l.scope, auth.userId, leadListTenant));
    // 本来就有全量查看授权时，其他并集项不改变结果；交集限制和 RLS 仍必须执行。
    if (leadListTenant && grants.some((s) => s.type === "all")) return limits.length ? eb.and(limits) : sql<SqlBool>`true`;
    return eb.and([eb.or(grants.map((s) => scopeExpr(eb, object, s, auth.userId, leadListTenant))), ...limits]);
  };
}

/** 只有能看本公司全部记录的人，才可直接读取公司级汇总。 */
export function canReadAll(auth: Auth, object: ObjectKey): boolean {
  return summarizeEffective(effective(auth.permissions, rulesOf(auth), object, "view")).scope === "all";
}

/** 能看到哪些记录。 */
export function viewFilter(auth: Auth, object: ObjectKey) {
  return opFilter(auth, object, "view");
}

export function listViewFilter(auth: Auth, object: ObjectKey) {
  return opFilter(auth, object, "view", "reject", true);
}

/** 关联只省略不可见记录，不能让一个看不到的关联阻断主记录。 */
export function relatedViewFilter(auth: Auth, object: ObjectKey) {
  return opFilter(auth, object, "view", "empty");
}

export function assertCanCreate(auth: Auth, object: ObjectKey): void {
  if (!objectPermission(auth.permissions, object).create) throw new AppError("FORBIDDEN");
}
