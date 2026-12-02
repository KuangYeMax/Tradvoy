// 状态规则（新建、修改、批量修改共用；整批一次查询，次数和条数无关）：
// 线索 L-03 新建固定新线索、L-06 手动互改、L-08 无效必选原因（改回清掉）、L-09 已转化只读且不能直接选；
// 公司 C-05 流失必选原因；商机 O-06 输单必选原因并记关闭时间、O-07 暂停必选原因（可填恢复日期）、
// O-08 赢单记关闭时间且公司自动变成交客户（C-06）、O-09 重开清关闭时间和不再适用的原因。
import { sql } from "kysely";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import type { Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { RawRow } from "./repo.ts";

type TenantAuth = Auth & { tenantId: string };
type Kind = "open" | "won" | "lost" | "paused" | "converted" | "invalid" | "customer" | "churned";

const STATUS: Partial<Record<ObjectKey, string>> = { leads: "status_id", companies: "status_id", opportunities: "stage_id" };
/** 进入某类状态时必填的原因列；离开时清掉。 */
const REASONS: Partial<Record<ObjectKey, Partial<Record<Kind, { column: string; key: string; label: string }>>>> = {
  leads: { invalid: { column: "invalid_reason_id", key: "invalidReasonId", label: "改成无效必须选原因" } },
  companies: { churned: { column: "churn_reason_id", key: "churnReasonId", label: "改成流失必须选原因" } },
  opportunities: {
    lost: { column: "lost_reason_id", key: "lostReasonId", label: "输单必须选原因" },
    paused: { column: "pause_reason_id", key: "pauseReasonId", label: "暂停必须选原因" },
  },
};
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
  if (object === "leads" && !befores) {
    // 新建固定为新线索（选项集排第一的；调用前 resolveOptions 已校验 / 补上默认值）
    const first = await trx
      .selectFrom("app.options")
      .select("id")
      .where("set_key", "=", "leadStatus")
      .where("archived_at", "is", null)
      .orderBy("sort")
      .executeTakeFirst();
    if (values.status_id !== first?.id) throw invalid("statusId", "新建的线索状态固定为新线索");
    values.invalid_reason_id = null;
    return;
  }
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
    const changed = (befores ?? [null]).some((b) => !b || b[col] !== next);
    if (changed) values.closed_at = kind === "won" || kind === "lost" ? sql`now()` : null;
    if (kind === "won") await markCustomers(trx, auth, values, befores, requestId);
  }
}

/** C-06：商机赢单 → 所属公司自动变成交客户（已经是成交客户的不动）。 */
async function markCustomers(trx: Trx, auth: TenantAuth, values: Record<string, unknown>, befores: RawRow[] | null, requestId: string) {
  const companyIds = [...new Set((befores ?? [null]).map((b) => String(values.company_id ?? b?.company_id)).filter((x) => x !== "undefined"))];
  if (!companyIds.length) return;
  const customer = await trx
    .selectFrom("app.options")
    .select("id")
    .where("set_key", "=", "companyStatus")
    .where("kind", "=", "customer")
    .where("archived_at", "is", null)
    .orderBy("sort")
    .executeTakeFirst();
  if (!customer) return;
  const changed = await sql<{ id: string; old: string }>`
    UPDATE app.companies c SET status_id = ${customer.id}, churn_reason_id = NULL
    FROM (SELECT id, status_id AS old FROM app.companies WHERE id = ANY(${companyIds}::uuid[]) AND deleted_at IS NULL FOR UPDATE) o
    WHERE c.id = o.id AND o.old <> ${customer.id}
    RETURNING c.id, o.old`.execute(trx);
  for (const r of changed.rows)
    await audit(
      trx,
      auth,
      { action: "record.update", object: "companies", recordId: r.id, changes: { statusId: [r.old, customer.id], via: "opportunity.won" } },
      requestId,
    );
}
