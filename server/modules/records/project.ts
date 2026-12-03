// 记录对外投影（P-12）：写入响应和动态时间线和列表 / 详情用同一条规则——指向别的记录的引用（含旧值），
// 查看人对目标对象看不到的一律置 null；删除时为同批恢复记下的内部元数据（连带明细、批次）只留在审计里，不给页面。
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import type { Trx } from "../../db/tx.ts";
import { optionHistoryKey, visibleOptionHistory, type OptionHistoryCaptions } from "./option-history.ts";
import { refColumns, visibleNames } from "./repo.ts";
import { AppError } from "../../http/errors.ts";
import { objects } from "../../../shared/objects.ts";

type Ids = Map<ObjectKey, Set<string>>;
type Names = Map<ObjectKey, Record<string, string>>;
type RecordLabels = Record<string, Record<string, string>>;
const canonicalId = (value: unknown) => (typeof value === "string" && value ? value.toLowerCase() : null);
const want = (ids: Ids, target: ObjectKey, value: unknown) => {
  const id = canonicalId(value);
  if (id) (ids.get(target) ?? ids.set(target, new Set()).get(target)!).add(id);
};
async function resolve(trx: Trx, auth: Auth, ids: Ids, holdTargets?: ReadonlySet<ObjectKey>): Promise<Names> {
  const seen: Names = new Map();
  for (const [target, set] of [...ids].sort(([a], [b]) => a.localeCompare(b)))
    seen.set(target, await visibleNames(trx, auth, target, [...set], holdTargets?.has(target) ?? false));
  return seen;
}
const nameOf = (seen: Names, target: ObjectKey, id: string) => {
  const names = seen.get(target);
  return names && Object.hasOwn(names, id) ? names[id] : undefined;
};
const keep = (seen: Names, target: ObjectKey, value: unknown) => {
  const id = canonicalId(value);
  return id ? (nameOf(seen, target, id) !== undefined ? id : null) : value;
};

/** 单条记录（接口字段名）：看不到的关联置 null。最多每类目标对象一次查询。 */
export async function projectRecord(trx: Trx, auth: Auth, object: ObjectKey, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const refs = refColumns(object);
  const ids: Ids = new Map();
  for (const r of refs) want(ids, r.target, data[r.key]);
  const seen = await resolve(trx, auth, ids);
  const out = { ...data };
  for (const r of refs) out[r.key] = keep(seen, r.target, out[r.key]);
  return out;
}

const companyTarget = new Set<ObjectKey>(["companies"]);
const taskTargets = new Set<ObjectKey>(["companies", "leads", "opportunities"]);

/** 父记录删除会先锁父再处理任务；任务更新也先锁父，避免相反顺序。后续仍核对变更和当前可见范围。 */
export async function holdTaskParents(trx: Trx, auth: Auth, columns: Record<string, unknown>): Promise<void> {
  const ids: Ids = new Map();
  for (const ref of refColumns("tasks")) if (taskTargets.has(ref.target)) want(ids, ref.target, columns[ref.column]);
  if (ids.size) await resolve(trx, auth, ids, taskTargets);
}

/** 只准新选当前人看得见的关联；编辑其他字段时可以保留原有、已隐藏的引用。 */
export async function assertVisibleRefs(
  trx: Trx,
  auth: Auth,
  object: ObjectKey,
  columns: Record<string, unknown>,
  before?: Record<string, unknown>,
): Promise<void> {
  const refs = refColumns(object).filter((r) => canonicalId(columns[r.column]) !== null && canonicalId(columns[r.column]) !== canonicalId(before?.[r.column]));
  const ids: Ids = new Map();
  for (const r of refs) want(ids, r.target, columns[r.column]);
  const locks = object === "contacts" || object === "opportunities" ? companyTarget : object === "tasks" && !before ? taskTargets : undefined;
  const seen = await resolve(trx, auth, ids, locks);
  for (const r of refs) {
    if (nameOf(seen, r.target, canonicalId(columns[r.column])!) !== undefined) continue;
    const labels = { companies: "公司", leads: "线索", opportunities: "商机", contacts: "联系人", tasks: "任务", approvals: "审批" };
    throw new AppError("REFERENCE_INVALID", { field: r.key, fieldZh: labels[r.target] }, [{ path: r.key, message: "关联记录已不可用，请重新选择。" }]);
  }
}

type Entry = { action: string; changes: unknown };

/** 动态时间线：每种动作只给页面需要的字段，引用按权限裁剪。 */
export async function projectTimeline<T extends Entry>(
  trx: Trx,
  auth: Auth,
  object: ObjectKey,
  rows: T[],
): Promise<(T & { changes: Record<string, unknown>; recordLabels: RecordLabels; optionLabels?: OptionHistoryCaptions })[]> {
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
      case "opportunity.contactAdded":
      case "opportunity.contactRoleChanged":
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
    const recordLabels: RecordLabels = {};
    const label = (key: string, target: ObjectKey, value: unknown) => {
      const id = canonicalId(value);
      if (!id) return;
      const name = nameOf(seen, target, id);
      if (name !== undefined) (recordLabels[key] ??= {})[id] = name;
    };
    if (["opportunity.contactAdded", "opportunity.contactRoleChanged", "opportunity.contactRemoved"].includes(r.action)) {
      ch.contactId = keep(seen, "contacts", ch.contactId);
      // 只为换公司时操作者可见、当前查看人仍可见的联系人补名称。旧、删除或隐藏项维持原来的通用提示。
      if ((r.changes as Record<string, unknown> | null)?.showContactName === true) label("contactId", "contacts", ch.contactId);
    } else {
      for (const [key, value] of Object.entries(ch)) {
        const target = refByKey.get(key);
        if (!target) continue;
        const project = (part: unknown) => {
          label(key, target, part);
          return keep(seen, target, part);
        };
        ch[key] = Array.isArray(value) ? value.map(project) : project(value);
      }
    }
    const labels =
      r.action === "record.update" ? visibleOptionHistory(object, ch, (r.changes as Record<string, unknown> | null)?.[optionHistoryKey]) : undefined;
    return { ...r, changes: ch, recordLabels, ...(labels ? { optionLabels: labels } : {}) };
  });
}
