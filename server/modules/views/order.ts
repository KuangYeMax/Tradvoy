import { sql } from "kysely";
import type { Trx } from "../../db/tx.ts";

// 同一账号在同类记录的连续新建和重排使用同一把事务锁，其他公司和对象不相互等待。
export async function lockOwnViews(trx: Trx, tenantId: string, userId: string, object: string) {
  const key = JSON.stringify(["saved-view-order", tenantId, userId, object]);
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`.execute(trx);
}

export async function reorderOwnViews(trx: Trx, tenantId: string, userId: string, object: string, ids: string[]) {
  // 只交换纳入此次重排的本人视图的既有位置；其它对象、同事的视图及未选页保持原位。
  await sql`
    WITH target AS MATERIALIZED (
      SELECT v.id, v.sort, v.created_at, input.ord
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS input(id, ord)
      JOIN app.saved_views AS v ON v.id = input.id
      WHERE v.tenant_id = ${tenantId} AND v.created_by = ${userId} AND v.object = ${object}
    ), ranked AS (
      SELECT id, row_number() OVER (ORDER BY ord) AS p FROM target
    ), slots AS (
      SELECT sort, row_number() OVER (ORDER BY sort, created_at, id) AS p FROM target
    )
    UPDATE app.saved_views AS v SET sort = slots.sort, updated_at = now()
    FROM ranked JOIN slots USING (p)
    WHERE v.id = ranked.id AND v.tenant_id = ${tenantId} AND v.created_by = ${userId}
      AND v.object = ${object} AND v.sort IS DISTINCT FROM slots.sort
  `.execute(trx);
}
