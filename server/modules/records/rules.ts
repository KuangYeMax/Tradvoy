// 状态规则（新建、修改、批量修改共用；整批一次查询，次数和条数无关）：
// 线索 L-03 新建固定新线索、L-06 手动互改、L-08 无效必选原因（改回清掉）、L-09 已转化只读且不能直接选；
// 公司 C-05 流失必选原因；商机 O-06 输单必选原因并记关闭时间、O-07 暂停必选原因（可填恢复日期）、
// O-08 赢单记关闭时间且公司自动变成交客户（C-06）、O-09 重开清关闭时间和不再适用的原因。
import { sql } from "kysely";
import { objects } from "../../../shared/objects.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { STATUS_REASONS } from "../../../shared/status.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { optionHistoryKey } from "./option-history.ts";
import type { RawRow } from "./repo.ts";

type TenantAuth = Auth & { tenantId: string };
type Kind = "open" | "won" | "lost" | "paused" | "converted" | "invalid" | "customer" | "churned";

const STATUS: Partial<Record<ObjectKey, string>> = { leads: "status_id", companies: "status_id", opportunities: "stage_id" };
const LABELS: Record<string, string> = {
  invalidReasonId: "改成无效必须选原因",
  churnReasonId: "改成流失必须选原因",
  lostReasonId: "输单必须选原因",
  pauseReasonId: "暂停必须选原因",
};
/** 进入某类状态时必填的原因列（字段表见 shared/status.ts）；离开时清掉。 */
const REASONS = Object.fromEntries(
  Object.entries(STATUS_REASONS).map(([object, byKind]) => [
    object,
    Object.fromEntries(
      Object.entries(byKind ?? {}).map(([kind, key]) => [
        kind,
        { column: objects[object as ObjectKey].fields.find((f) => f.key === key)!.column, key: key!, label: LABELS[key!]! },
      ]),
    ),
  ]),
) as Partial<Record<ObjectKey, Partial<Record<Kind, { column: string; key: string; label: string }>>>>;
const invalid = (path: string, message: string) => new AppError("VALIDATION_FAILED", {}, [{ path, message }]);

async function kindsOf(trx: Trx, ids: string[]): Promise<Map<string, Kind>> {
  if (!ids.length) return new Map();
  const rows = await trx
    .selectFrom("app.options")
    .select(["id", "kind"])
    .where("id", "in", [...new Set(ids)])
    .execute();
  return new Map(rows.map((r) => [r.id, r.kind as Kind]));
}

/**
 * 在写入前改写 values（补关闭时间、清掉不适用的原因），不合规则就抛错。befores 为 null 表示新建。
 * 赢单时把所属公司改成成交客户（同一事务，写公司的变更记录）。
 */
export async function applyStatusRules(
  trx: Trx,
  auth: TenantAuth,
  object: ObjectKey,
  values: Record<string, unknown>,
  befores: RawRow[] | null,
  requestId: string,
): Promise<void> {
  const col = STATUS[object];
  if (!col) return;
  if (object === "leads" && befores?.some((b) => b.converted_at)) throw new AppError("RECORD_READONLY", { reason: "已转化的线索只读" });
  if (object === "leads" && !befores) return; // 新建线索的状态已由 applyCreateDefaults 固定
  const reasons = REASONS[object] ?? {};
  const next = values[col] as string | undefined;
  const reasonOnly = Object.values(reasons).filter((r) => values[r.column] !== undefined);
  if (next === undefined && !reasonOnly.length) return; // 和状态无关的修改：不多查库
  const kinds = await kindsOf(trx, [...(next ? [next] : []), ...(befores ?? []).map((b) => String(b[col]))]);

  if (next === undefined) {
    // 只改原因：只能改当前状态需要的那个原因，且不能清空
    for (const r of reasonOnly) {
      const kind = Object.entries(reasons).find(([, x]) => x === r)![0] as Kind;
      if ((befores ?? []).some((b) => kinds.get(String(b[col])) !== kind)) throw invalid(r.key, "当前状态不需要这个原因");
      if (values[r.column] === null) throw invalid(r.key, r.label);
    }
    return;
  }
  const kind = kinds.get(next);
  if (!kind) return; // 选项不存在由 resolveOptions 报错
  if (object === "leads" && kind === "converted") throw invalid("statusId", "已转化只能通过「转化」完成，不能直接选");
  const need = reasons[kind];
  for (const r of Object.values(reasons)) {
    if (r === need) {
      if (!values[r.column]) throw invalid(r.key, r.label);
    } else values[r.column] = null; // 离开这类状态：清掉不再适用的原因
  }
  if (object === "opportunities") {
    if (kind !== "paused") values.resume_at = null;
    // 关闭时间只给真正换了阶段的记录记 / 清：同阶段重提、批量里本来就在这个阶段的，保持原值（逐行判断，在同一条 UPDATE 里）
    const closedAt = kind === "won" || kind === "lost" ? sql`now()` : sql`NULL`;
    values.closed_at = befores ? sql`CASE WHEN stage_id = ${next} THEN closed_at ELSE ${closedAt} END` : closedAt;
    // C-06 只在真正进入赢单时回写公司；本来就是赢单的（重提、混合批次里的）不碰公司，免得盖掉手工调整
    if (kind === "won") {
      const entering = befores ? befores.filter((b) => kinds.get(String(b[col])) !== "won") : [null];
      const companyIds = entering.map((b) => (values.company_id ?? b?.company_id) as string | undefined).filter((x): x is string => Boolean(x));
      await markCustomers(trx, auth, [...new Set(companyIds)], requestId);
    }
  }
}

/**
 * C-06：商机赢单 → 所属公司改成成交客户（已经是的不动），并逐家写变更记录。
 * 查选项、改公司、写审计是同一条语句，往返次数和公司数无关。
 * 回写不改外键键值，用 NO KEY UPDATE，兼容关联校验持有的 KEY SHARE 锁。
 */
async function markCustomers(trx: Trx, auth: TenantAuth, companyIds: string[], requestId: string) {
  if (!companyIds.length) return;
  await sql`
    WITH cust AS (
      SELECT id FROM app.options
      WHERE set_key = 'companyStatus' AND kind = 'customer' AND archived_at IS NULL
      ORDER BY builtin DESC, sort LIMIT 1
    ), o AS (
      SELECT c.id, c.status_id AS old FROM app.companies c, cust
      WHERE c.id = ANY(${companyIds}::uuid[]) AND c.deleted_at IS NULL AND c.status_id <> cust.id
      ORDER BY c.id
      FOR NO KEY UPDATE OF c
    ), u AS (
      UPDATE app.companies c SET status_id = cust.id, churn_reason_id = NULL, updated_at = now()
      FROM o, cust WHERE c.id = o.id
      RETURNING c.id, o.old, cust.id AS new
    ), touched_options AS (
      SELECT old AS id FROM u UNION SELECT new AS id FROM u
    ), captions AS MATERIALIZED (
      SELECT opt.id, jsonb_build_object('set', opt.set_key, 'key', opt.key, 'label', opt.label, 'labels', opt.labels) AS value
      FROM touched_options wanted JOIN app.options opt USING (id)
      WHERE opt.set_key = 'companyStatus'
    )
    INSERT INTO app.audit_log (tenant_id, actor_id, action, object, record_id, changes, request_id)
    SELECT ${auth.tenantId}, ${auth.userId}, 'record.update', 'companies', u.id,
           jsonb_build_object(
             'statusId', jsonb_build_array(u.old, u.new), 'via', 'opportunity.won',
             ${optionHistoryKey}::text, jsonb_strip_nulls(jsonb_build_object(u.old::text, before_name.value, u.new::text, after_name.value))
           ), ${requestId}
    FROM u
    LEFT JOIN captions before_name ON before_name.id = u.old
    LEFT JOIN captions after_name ON after_name.id = u.new`.execute(trx);
}

/** L-03：新建线索的状态固定为内置「新线索」（按内置标识，不看排序；选项可以重排）。在 resolveOptions 之前调用。 */
export async function applyCreateDefaults(trx: Trx, object: ObjectKey, values: Record<string, unknown>): Promise<void> {
  if (object !== "leads") return;
  const fresh = await trx
    .selectFrom("app.options")
    .select("id")
    .where("set_key", "=", "leadStatus")
    .where("key", "=", "new")
    .where("builtin", "=", true)
    .executeTakeFirstOrThrow();
  if (values.status_id !== undefined && values.status_id !== fresh.id) throw invalid("statusId", "新建的线索状态固定为新线索");
  values.status_id = fresh.id;
  values.invalid_reason_id = null;
}
