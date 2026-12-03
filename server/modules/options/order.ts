// 同组选项移动：靠业务编号定位，只调整顺序，不改系统含义或引用。
import { sql } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { audit } from "../audit/audit.ts";

type Move = { set: string; anchorId: string; placement: "before" | "after" };

export async function moveOption(trx: Trx, auth: Auth & { tenantId: string }, id: string, move: Move, requestId?: string): Promise<boolean> {
  const { tenantId } = auth;
  const { set, anchorId, placement } = move;
  if (id === anchorId) throw new AppError("VALIDATION_FAILED");
  // 新增/删除等后续改变同组顺序的操作应共用本锁。
  await sql`select pg_advisory_xact_lock(hashtextextended(${`option-order:${tenantId}:${set}`}, 0))`.execute(trx);
  const result = await sql<{ previous: number; next: number }>`
    with ranked as materialized (
      select id, row_number() over (order by sort, id)::integer as position
      from app.options where tenant_id = ${tenantId} and set_key = ${set}
    ), movement as (
      select source.position as previous,
             anchor.position + ${placement === "after" ? 1 : 0}::integer
               - (source.position < anchor.position)::integer as next
      from ranked source cross join ranked anchor
      where source.id = ${id} and anchor.id = ${anchorId}
    ), positions as (
      select r.id, case
        when r.id = ${id} then m.next
        when r.position between m.previous + 1 and m.next then r.position - 1
        when r.position between m.next and m.previous - 1 then r.position + 1
        else r.position end as sort
      from ranked r cross join movement m where m.previous <> m.next
    ), updated as (
      update app.options o set sort = p.sort
      from positions p
      where o.tenant_id = ${tenantId} and o.set_key = ${set} and o.id = p.id and o.sort <> p.sort
    )
    select previous, next from movement
  `.execute(trx);
  const moved = result.rows[0];
  if (!moved) throw new AppError("NOT_FOUND");
  if (moved.previous === moved.next) return false;
  await audit(trx, auth, { action: "option.reorder", object: "options", recordId: id, changes: { position: [moved.previous, moved.next] } }, requestId);
  return true;
}
