// 规则主体和规则本身在同一公司事务内维护；不把权限绑定塞回无外键的数组。
import { sql } from "kysely";
import { MAX_RULES_PER_TENANT } from "../../../shared/data-rules.ts";
import type { Trx } from "../../db/tx.ts";
import { AppError } from "../../http/errors.ts";

export const subjectColumns = [
  sql<
    string[]
  >`ARRAY(SELECT user_id FROM app.data_rule_members m WHERE m.tenant_id = app.data_rules.tenant_id AND m.rule_id = app.data_rules.id ORDER BY user_id)`.as(
    "user_ids",
  ),
  sql<
    string[]
  >`ARRAY(SELECT role_id FROM app.data_rule_roles t WHERE t.tenant_id = app.data_rules.tenant_id AND t.rule_id = app.data_rules.id ORDER BY role_id)`.as(
    "role_ids",
  ),
] as const;

export async function replaceSubjects(trx: Trx, tenantId: string, ruleId: string, userIds?: string[], roleIds?: string[]): Promise<void> {
  if (userIds !== undefined) {
    await trx.deleteFrom("app.data_rule_members").where("tenant_id", "=", tenantId).where("rule_id", "=", ruleId).execute();
    if (userIds.length)
      await trx
        .insertInto("app.data_rule_members")
        .values([...new Set(userIds)].map((user_id) => ({ tenant_id: tenantId, rule_id: ruleId, user_id })))
        .execute();
  }
  if (roleIds !== undefined) {
    await trx.deleteFrom("app.data_rule_roles").where("tenant_id", "=", tenantId).where("rule_id", "=", ruleId).execute();
    if (roleIds.length)
      await trx
        .insertInto("app.data_rule_roles")
        .values([...new Set(roleIds)].map((role_id) => ({ tenant_id: tenantId, rule_id: ruleId, role_id })))
        .execute();
  }
}

export async function allocateSlot(trx: Trx, tenantId: string): Promise<number> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`data-rule:${tenantId}`}))`.execute(trx);
  const rows = await trx.selectFrom("app.data_rules").select("slot").where("tenant_id", "=", tenantId).limit(MAX_RULES_PER_TENANT).execute();
  const used = new Set(rows.map((r) => r.slot));
  for (let i = 1; i <= MAX_RULES_PER_TENANT; i++) if (!used.has(i)) return i;
  throw new AppError("VALIDATION_FAILED", {}, [{ path: "key", message: `每家公司最多 ${MAX_RULES_PER_TENANT} 条数据规则` }]);
}
