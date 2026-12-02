// 记录对外投影（P-12）：写入响应和动态时间线和列表 / 详情用同一条规则——指向别的记录的引用（含旧值），
// 查看人对目标对象看不到的一律置 null；删除时为同批恢复记下的内部元数据（连带明细、批次）只留在审计里，不给页面。
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import type { Trx } from "../../db/tx.ts";
import { refColumns, visibleNames } from "./repo.ts";
import { AppError } from "../../http/errors.ts";
import { objects } from "../../../shared/objects.ts";

type Ids = Map<ObjectKey, Set<string>>;
const want = (ids: Ids, target: ObjectKey, v: unknown) => {
  if (typeof v === "string" && v) (ids.get(target) ?? ids.set(target, new Set()).get(target)!).add(v);
};
async function resolve(trx: Trx, auth: Auth, ids: Ids): Promise<Set<string>> {
  const seen = new Set<string>();
  for (const [target, set] of ids) for (const id of Object.keys(await visibleNames(trx, auth, target, [...set]))) seen.add(id);
  return seen;
}
const keep = (seen: Set<string>, v: unknown) => (typeof v === "string" && v && !seen.has(v) ? null : v);

/** 单条记录（接口字段名）：看不到的关联置 null。最多每类目标对象一次查询。 */
export async function projectRecord(trx: Trx, auth: Auth, object: ObjectKey, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const refs = refColumns(object);
  const ids: Ids = new Map();
  for (const r of refs) want(ids, r.target, data[r.key]);
  const seen = await resolve(trx, auth, ids);
  const out = { ...data };
  for (const r of refs) out[r.key] = keep(seen, out[r.key]);
  return out;
}

/** 只准新选当前人看得见的关联；编辑其他字段时可以保留原有、已隐藏的引用。 */
export async function assertVisibleRefs(
  trx: Trx,
  auth: Auth,
  object: ObjectKey,
  columns: Record<string, unknown>,
  before: readonly Record<string, unknown>[] = [],
): Promise<void> {
  const refs = refColumns(object).filter(
    (r) => typeof columns[r.column] === "string" && (!before.length || before.some((row) => columns[r.column] !== row[r.column])),
  );
  const ids: Ids = new Map();
  for (const r of refs) want(ids, r.target, String(columns[r.column]).toLowerCase());
  const seen = await resolve(trx, auth, ids);
  for (const r of refs) if (!seen.has(String(columns[r.column]).toLowerCase())) throw new AppError("REFERENCE_INVALID", { field: r.key });
}

type Entry = { action: string; changes: unknown };

/** 动态时间线：每种动作只给页面需要的字段，引用按权限裁剪。 */
export async function projectTimeline<T extends Entry>(
  trx: Trx,
  auth: Auth,
  object: ObjectKey,
  rows: T[],
): Promise<(T & { changes: Record<string, unknown> })[]> {
  const refByKey = new Map(refColumns(object).map((r) => [r.key, r.target]));
  const fieldKeys = new Set([...objects[object].fields.map((f) => f.key), ...refByKey.keys(), "custom"]);
  const ids: Ids = new Map();
  const pick = (r: Entry): Record<string, unknown> => {
    const ch = (r.changes ?? {}) as Record<string, unknown>;
    switch (r.action) {
      case "record.create":
      case "record.update": {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(ch)) {
          if (!fieldKeys.has(k)) continue;
          out[k] = v;
          const t = refByKey.get(k);
          if (t) for (const x of r.action === "record.update" && Array.isArray(v) ? v : [v]) want(ids, t, x);
        }
        return out;
      }
      case "record.delete":
        return typeof ch.batchSize === "number" ? { batchSize: ch.batchSize } : {};
      case "opportunity.contactRemoved":
        want(ids, "contacts", ch.contactId);
        return { contactId: ch.contactId ?? null, roleId: ch.roleId ?? null };
      case "comment.create":
      case "comment.delete":
        return { commentId: ch.commentId ?? null };
      case "attachment.upload":
        return { attachmentId: ch.attachmentId ?? null, fileName: ch.fileName ?? null };
      default:
        return {}; // 连带清理（task.cascadeDelete / task.detached / lead.linkCleared）等内部记录：页面只显示动作本身
    }
  };
  const picked = rows.map((r) => ({ r, ch: pick(r) }));
  const seen = await resolve(trx, auth, ids);
  return picked.map(({ r, ch }) => {
    if (r.action === "opportunity.contactRemoved") ch.contactId = keep(seen, ch.contactId);
    else
      for (const k of Object.keys(ch)) if (refByKey.has(k)) ch[k] = Array.isArray(ch[k]) ? (ch[k] as unknown[]).map((x) => keep(seen, x)) : keep(seen, ch[k]);
    return { ...r, changes: ch };
  });
}
