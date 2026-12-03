// 公司上下文：每个业务请求在一个事务里先 set_config('app.tenant_id' / 'app.user_id', …, true)，行级安全据此过滤。
import { sql, type Kysely, type Transaction } from "kysely";
import { AppError, fromDatabase } from "../http/errors.ts";
import { condProblem, MAX_RULES_PER_TENANT, type DataRule } from "../../shared/data-rules.ts";
import type { Auth } from "../http/env.ts";
import type { DB } from "./schema.ts";

export type Trx = Transaction<DB>;

type ReadSnapshot = { snapshot: string | null; instance: string };
const readSnapshots = new WeakMap<Trx, ReadSnapshot>();
export const snapshotOf = (trx: Trx) => readSnapshots.get(trx);

async function run<T>(db: Kysely<DB>, tenantId: string | null, userId: string | null, fn: (trx: Trx) => Promise<T>, readSnapshot = false): Promise<T> {
  try {
    const txn = db.transaction();
    return await (readSnapshot ? txn.setIsolationLevel("repeatable read").setAccessMode("read only") : txn).execute(async (trx) => {
      if (readSnapshot) {
        const observation = (
          await sql<ReadSnapshot>`
          SELECT set_config('app.tenant_id', ${tenantId ?? ""}, true),
                 set_config('app.user_id', ${userId ?? ""}, true),
                 CASE WHEN NOT pg_is_in_recovery() THEN pg_current_snapshot()::text END AS snapshot,
                 pg_postmaster_start_time()::text || ':' || current_database() AS instance
        `.execute(trx)
        ).rows[0];
        if (observation?.snapshot) readSnapshots.set(trx, observation);
      } else {
        await sql`SELECT set_config('app.tenant_id', ${tenantId ?? ""}, true), set_config('app.user_id', ${userId ?? ""}, true)`.execute(trx);
      }
      return fn(trx);
    });
  } catch (e) {
    throw fromDatabase(e);
  }
}

/** 在当前公司里执行；没有当前公司（如只有平台身份）就拒绝。 */
export function inTenant<T>(db: Kysely<DB>, auth: Auth, fn: (trx: Trx) => Promise<T>, readSnapshot = false): Promise<T> {
  if (!auth.tenantId) throw new AppError("FORBIDDEN");
  return run(
    db,
    auth.tenantId,
    auth.userId,
    async (trx) => {
      if (!auth.permissions.admin && !auth.rules) auth.rules = await loadRules(trx, auth.userId, auth.roleId);
      return fn(trx);
    },
    readSnapshot,
  );
}

/** 本人或本人角色适用的启用规则（P-10）。一个请求只取一次。 */
export async function loadRules(trx: Trx, userId: string, roleId: string | null): Promise<DataRule[]> {
  const rows = await trx
    .selectFrom("app.data_rules as r")
    .select(["r.id", "r.kind", "r.key", "r.name", "r.object", "r.ops"])
    .where("r.enabled", "=", true)
    .where((eb) =>
      eb.or([
        eb.exists(
          eb
            .selectFrom("app.data_rule_members as m")
            .select("m.rule_id")
            .whereRef("m.tenant_id", "=", "r.tenant_id")
            .whereRef("m.rule_id", "=", "r.id")
            .where("m.user_id", "=", userId),
        ),
        ...(roleId
          ? [
              eb.exists(
                eb
                  .selectFrom("app.data_rule_roles as t")
                  .select("t.rule_id")
                  .whereRef("t.tenant_id", "=", "r.tenant_id")
                  .whereRef("t.rule_id", "=", "r.id")
                  .where("t.role_id", "=", roleId),
              ),
            ]
          : []),
      ]),
    )
    .limit(MAX_RULES_PER_TENANT + 1)
    .execute();
  if (rows.length > MAX_RULES_PER_TENANT) throw new AppError("INTERNAL");
  return rows.map((r) => {
    const object = r.object as DataRule["object"];
    const ops = r.ops as DataRule["ops"];
    // 历史配置不合法时拒绝，不能静默漏掉一条限制规则。
    for (const scope of Object.values(ops)) if (scope?.type === "filter" && condProblem(object, scope.filter)) throw new AppError("INTERNAL");
    return { id: r.id, kind: r.kind as DataRule["kind"], key: r.key, name: r.name, object, ops };
  });
}

/** 只带用户身份、不带公司（平台管理、我的公司列表、接受邀请等走 SECURITY DEFINER 函数的场景）。 */
export function asUser<T>(db: Kysely<DB>, userId: string | null, fn: (trx: Trx) => Promise<T>): Promise<T> {
  return run(db, null, userId, fn);
}
