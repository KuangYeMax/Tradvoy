// 公司上下文：每个业务请求在一个事务里先 set_config('app.tenant_id' / 'app.user_id', …, true)，行级安全据此过滤。
import { sql, type Kysely, type Transaction } from "kysely";
import { AppError, fromDatabase } from "../http/errors.ts";
import type { DataRule } from "../../shared/data-rules.ts";
import type { Auth } from "../http/env.ts";
import type { DB } from "./schema.ts";

export type Trx = Transaction<DB>;

async function run<T>(db: Kysely<DB>, tenantId: string | null, userId: string | null, fn: (trx: Trx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction().execute(async (trx) => {
      await sql`SELECT set_config('app.tenant_id', ${tenantId ?? ""}, true), set_config('app.user_id', ${userId ?? ""}, true)`.execute(trx);
      return fn(trx);
    });
  } catch (e) {
    throw fromDatabase(e);
  }
}

/** 在当前公司里执行；没有当前公司（如只有平台身份）就拒绝。 */
export function inTenant<T>(db: Kysely<DB>, auth: Auth, fn: (trx: Trx) => Promise<T>): Promise<T> {
  if (!auth.tenantId) throw new AppError("FORBIDDEN");
  return run(db, auth.tenantId, auth.userId, async (trx) => {
    if (!auth.permissions.admin && !auth.rules) auth.rules = await loadRules(trx, auth.userId, auth.roleId);
    return fn(trx);
  });
}

/** 本人或本人角色适用的启用规则（P-10）。一个请求只取一次。 */
export async function loadRules(trx: Trx, userId: string, roleId: string | null): Promise<DataRule[]> {
  const rows = await trx
    .selectFrom("app.data_rules")
    .select(["id", "kind", "key", "name", "object", "user_ids", "role_ids", "ops"])
    .where("enabled", "=", true)
    .where((eb) => eb.or([sql<boolean>`user_ids @> ARRAY[${userId}]::uuid[]`, ...(roleId ? [sql<boolean>`role_ids @> ARRAY[${roleId}]::uuid[]`] : [])]))
    .execute();
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as DataRule["kind"],
    key: r.key,
    name: r.name,
    object: r.object as DataRule["object"],
    userIds: r.user_ids,
    roleIds: r.role_ids,
    ops: r.ops as DataRule["ops"],
  }));
}

/** 只带用户身份、不带公司（平台管理、我的公司列表、接受邀请等走 SECURITY DEFINER 函数的场景）。 */
export function asUser<T>(db: Kysely<DB>, userId: string | null, fn: (trx: Trx) => Promise<T>): Promise<T> {
  return run(db, null, userId, fn);
}
