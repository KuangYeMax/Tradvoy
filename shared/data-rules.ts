// 数据规则（P-10）的模型和判定，前后端共用。
// 某人对某类记录某操作的最终范围 =（角色范围 ∪ 默认访问 ∪ 共享）∩ 每条限制规则。
// - 默认访问只给「角色本来就有这个操作」的人补范围，不替他打开操作；
// - 共享规则可以替没有该操作的人打开（只限规则给的那批记录）；
// - 限制规则优先级最高：范围外即使角色或共享允许也挡住；
// - 管理员不受规则约束（「配置一切、看一切」，P-05）。
// 条件只支持能在 SQL 和这里得出同一结果的写法：文本类 / 选项 / 固定取值 / 人 / 关联 / 国家 / 是否 字段的
// 等于、不等于、在列表中、为空、不为空，「且 / 或」成组（最多 3 层、20 个条件）。
import { objects, systemColumns, type FieldDef } from "./objects.ts";
import { objectPermission, type ObjectKey, type RolePermissions } from "./permissions.ts";

export const ruleKinds = ["default", "share", "restrict"] as const;
export type RuleKind = (typeof ruleKinds)[number];
export const ruleOps = ["view", "edit", "delete"] as const;
export type RuleOp = (typeof ruleOps)[number];
export const condOps = ["eq", "neq", "in", "empty", "notEmpty"] as const;
export type CondOp = (typeof condOps)[number];

export type Leaf = { field: string; op: CondOp; value?: string | boolean | null | (string | boolean)[] };
export type Cond = { all: Cond[] } | { any: Cond[] } | Leaf;
export type RuleScope = { type: "all" } | { type: "own" } | { type: "created" } | { type: "ids"; ids: string[] } | { type: "filter"; filter: Cond };
export type DataRule = {
  id: string;
  kind: RuleKind;
  key: string;
  name: string;
  object: ObjectKey;
  ops: Partial<Record<RuleOp, RuleScope>>;
};

export const MAX_DEPTH = 3;
export const MAX_LEAVES = 20;
export const MAX_RULES_PER_TENANT = 64;
export const MAX_SCOPE_VALUES = 500;
const COMPARABLE: FieldDef["type"][] = ["text", "email", "url", "select", "option", "user", "relation", "country", "subdivision", "boolean"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type StorageKind = "text" | "boolean" | "uuid";

/** 字段白名单同时描述数据库值的类型，保存校验与 SQL 判定共用。 */
export function conditionField(object: ObjectKey, field: string): { column: string; kind: StorageKind } | undefined {
  if (field === "ownerId" || field === "createdBy") return { column: systemColumns[field], kind: "uuid" };
  const f = objects[object].fields.find((x) => x.key === field);
  if (!f || !COMPARABLE.includes(f.type)) return undefined;
  return { column: f.column, kind: f.type === "boolean" ? "boolean" : ["option", "user", "relation"].includes(f.type) ? "uuid" : "text" };
}

export function condColumn(object: ObjectKey, field: string): string | undefined {
  return conditionField(object, field)?.column;
}

/** 校验条件：字段在白名单里、层数和条件数不超限、值的形状和运算符对得上。返回第一个问题。 */
export function condProblem(object: ObjectKey, c: Cond, depth = 1, count = { n: 0, values: 0 }): string | undefined {
  if (depth > MAX_DEPTH) return `条件最多 ${MAX_DEPTH} 层`;
  if (typeof c !== "object" || c === null || Array.isArray(c)) return "条件格式不对";
  if ("all" in c || "any" in c) {
    const list = "all" in c ? c.all : c.any;
    if (!Array.isArray(list) || !list.length) return "条件组不能为空";
    for (const x of list) {
      const p = condProblem(object, x, depth + 1, count);
      if (p) return p;
    }
    return undefined;
  }
  if (++count.n > MAX_LEAVES) return `最多 ${MAX_LEAVES} 个条件`;
  const field = typeof c.field === "string" ? conditionField(object, c.field) : undefined;
  if (!field) return `字段 ${String(c.field)} 不能用在条件里`;
  if (!(condOps as readonly string[]).includes(c.op)) return `不支持的运算符 ${String(c.op)}`;
  if (c.op === "empty" || c.op === "notEmpty") return c.value === undefined ? undefined : "空值条件不接收比较值";
  const scalar = (v: unknown) => (field.kind === "boolean" ? typeof v === "boolean" : typeof v === "string" && (field.kind !== "uuid" || UUID.test(v)));
  if (c.op === "in") {
    if (!Array.isArray(c.value) || c.value.length > 200) return "「在列表中」要给一组值（最多 200 个）";
    if (!c.value.every(scalar)) return "比较值类型与字段不一致";
    count.values += c.value.length;
    if (count.values > MAX_SCOPE_VALUES) return `一组规则最多比较 ${MAX_SCOPE_VALUES} 个值`;
  } else if (!scalar(c.value)) {
    return "比较值类型与字段不一致";
  }
  return undefined;
}

const canonical = (v: unknown, kind: StorageKind) => (kind === "uuid" && typeof v === "string" ? v.toLowerCase() : v);

/** 在一行（列名 → 值）上判定条件，和 SQL 版（server/modules/records/scope.ts）同义。 */
export function matches(object: ObjectKey, c: Cond, row: Record<string, unknown>): boolean {
  if ("all" in c) return c.all.every((x) => matches(object, x, row));
  if ("any" in c) return c.any.some((x) => matches(object, x, row));
  const f = conditionField(object, c.field)!;
  const v = canonical(row[f.column], f.kind);
  const empty = v === null || v === undefined || (f.kind === "text" && v === "");
  switch (c.op) {
    case "eq":
      return !empty && v === canonical(c.value, f.kind);
    case "neq":
      return empty || v !== canonical(c.value, f.kind);
    case "in":
      return !empty && (c.value as unknown[]).some((item) => v === canonical(item, f.kind));
    case "empty":
      return empty;
    case "notEmpty":
      return !empty;
  }
}

export function scopeMatches(object: ObjectKey, s: RuleScope, row: Record<string, unknown>, userId: string): boolean {
  switch (s.type) {
    case "all":
      return true;
    case "own":
      return row.owner_id === userId;
    case "created":
      return row.created_by === userId;
    case "ids":
      return s.ids.some((id) => id.toLowerCase() === row.id);
    case "filter":
      return matches(object, s.filter, row);
  }
}

export type Effective = {
  /** 能不能做这个操作（角色有，或有共享规则给了） */
  allowed: boolean;
  /** 角色给的范围（没有这个操作时为 null） */
  base: RuleScope | null;
  /** 默认访问 + 共享补进来的范围（任一满足即可） */
  grants: { rule: DataRule; scope: RuleScope }[];
  /** 限制规则（必须每条都满足） */
  limits: { rule: DataRule; scope: RuleScope }[];
};

const roleScope = (p: RolePermissions, object: ObjectKey, op: RuleOp): RuleScope | null => {
  const s = objectPermission(p, object)[op];
  return s === "none" ? null : { type: s };
};

/** 合成某人对某类记录某操作的范围。rules 是已按「本人或本人角色」挑出来的启用规则。 */
export function effective(p: RolePermissions, rules: DataRule[], object: ObjectKey, op: RuleOp): Effective {
  const base = roleScope(p, object, op);
  if (p.admin) return { allowed: true, base, grants: [], limits: [] };
  const mine = rules.filter((r) => r.object === object && r.ops[op]);
  const grants = mine.filter((r) => r.kind === "share" || (r.kind === "default" && base)).map((rule) => ({ rule, scope: rule.ops[op]! }));
  const limits = mine.filter((r) => r.kind === "restrict").map((rule) => ({ rule, scope: rule.ops[op]! }));
  return { allowed: Boolean(base) || grants.length > 0, base, grants, limits };
}

/** 权限检查页按合成后的范围汇报，不把角色的原始范围当作结果。 */
export function summarizeEffective(e: Effective): { result: "allow" | "scoped" | "deny"; scope: string | null } {
  if (!e.allowed) return { result: "deny", scope: null };
  const grants = [...(e.base ? [e.base] : []), ...e.grants.map((entry) => entry.scope)];
  const limits = e.limits.map((entry) => entry.scope).filter((scope) => scope.type !== "all");
  if (grants.some((scope) => scope.type === "all")) {
    if (!limits.length) return { result: "allow", scope: "all" };
    return { result: "scoped", scope: limits.length === 1 ? limits[0]!.type : "rules" };
  }
  const kind = grants[0]?.type;
  const singleKind = kind && grants.every((scope) => scope.type === kind);
  return { result: "scoped", scope: !limits.length && singleKind ? kind : "rules" };
}

/** 一行记录是否在最终范围内（改、删前逐行判定用）。 */
export function rowAllowed(e: Effective, object: ObjectKey, row: Record<string, unknown>, userId: string): boolean {
  if (!e.allowed) return false;
  const inAny = (e.base && scopeMatches(object, e.base, row, userId)) || e.grants.some((g) => scopeMatches(object, g.scope, row, userId));
  return Boolean(inAny) && e.limits.every((l) => scopeMatches(object, l.scope, row, userId));
}
