// 记录范围（P-08/P-10/P-12）：权限在服务端生效，列表、详情、改、删都按当前人的角色和数据规则裁剪。
// 最终范围 =（角色范围 ∪ 默认访问 ∪ 共享）∩ 每条限制规则，合成见 shared/data-rules.ts；这里把它变成 SQL 条件（列表）或逐行判定（改、删）。
import { sql, type Expression, type ExpressionBuilder, type SqlBool } from "kysely";
import { conditionField, effective, rowAllowed, type Cond, type DataRule, type RuleOp, type RuleScope } from "../../../shared/data-rules.ts";
import { objectPermission, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";

type Row = Record<string, unknown> & { owner_id: string; created_by: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EB = ExpressionBuilder<any, any>;

/** 规则在 inTenant 开头按当前人加载；没加载就判定是程序错误，宁可拒绝也不放宽（限制规则不能被漏掉）。 */
function rulesOf(auth: Auth): DataRule[] {
  if (auth.permissions.admin) return [];
  if (!auth.rules) throw new AppError("INTERNAL");
  return auth.rules;
}

function condExpr(eb: EB, object: ObjectKey, c: Cond): Expression<SqlBool> {
  if ("all" in c) return eb.and(c.all.map((x) => condExpr(eb, object, x)));
  if ("any" in c) return eb.or(c.any.map((x) => condExpr(eb, object, x)));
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

function scopeExpr(eb: EB, object: ObjectKey, s: RuleScope, userId: string): Expression<SqlBool> {
  switch (s.type) {
    case "all":
      return sql<SqlBool>`true`;
    case "own":
      return eb("owner_id", "=", userId);
    case "created":
      return eb("created_by", "=", userId);
    case "ids":
      return s.ids.length ? eb("id", "in", s.ids) : sql<SqlBool>`false`;
    case "filter":
      return condExpr(eb, object, s.filter);
  }
}

/** 某操作的 SQL 范围条件；完全不能做时直接拒绝。 */
export function opFilter(auth: Auth, object: ObjectKey, op: RuleOp, invisible: "reject" | "empty" = "reject") {
  const e = effective(auth.permissions, rulesOf(auth), object, op);
  if (!e.allowed) {
    if (invisible === "empty") return () => sql<SqlBool>`false`;
    throw new AppError("FORBIDDEN");
  }
  return (eb: EB) => {
    const any = [...(e.base ? [e.base] : []), ...e.grants.map((g) => g.scope)].map((s) => scopeExpr(eb, object, s, auth.userId));
    const limits = e.limits.map((l) => scopeExpr(eb, object, l.scope, auth.userId));
    return eb.and([eb.or(any), ...limits]);
  };
}

/** 能看到哪些记录。 */
export function viewFilter(auth: Auth, object: ObjectKey) {
  return opFilter(auth, object, "view");
}

/** 关联只省略不可见记录，不能让一个看不到的关联阻断主记录。 */
export function relatedViewFilter(auth: Auth, object: ObjectKey) {
  return opFilter(auth, object, "view", "empty");
}

export function assertCanCreate(auth: Auth, object: ObjectKey): void {
  if (!objectPermission(auth.permissions, object).create) throw new AppError("FORBIDDEN");
}

function assertRow(auth: Auth, object: ObjectKey, op: RuleOp, row: Row): void {
  if (!rowAllowed(effective(auth.permissions, rulesOf(auth), object, op), object, row, auth.userId)) throw new AppError("FORBIDDEN");
}

export function assertCanEdit(auth: Auth, object: ObjectKey, row: Row): void {
  assertRow(auth, object, "edit", row);
}

export function assertCanDelete(auth: Auth, object: ObjectKey, row: Row): void {
  assertRow(auth, object, "delete", row);
}
