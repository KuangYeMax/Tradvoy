// 在已通过查看权限的详情上统计可见任务。公司、线索、商机均按 (tenant_id, 关联 ID) 的现有索引查询。
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import type { Trx } from "../../db/tx.ts";
import { relatedViewFilter } from "./scope.ts";

export async function visibleTaskCount(trx: Trx, auth: Auth & { tenantId: string }, object: ObjectKey, id: string): Promise<number | undefined> {
  const column = object === "leads" ? "lead_id" : object === "companies" ? "company_id" : object === "opportunities" ? "opportunity_id" : undefined;
  if (!column) return;
  const row = await trx
    .selectFrom("app.tasks")
    .select((eb) => eb.fn.countAll().as("count"))
    .where("tenant_id", "=", auth.tenantId)
    .where(column, "=", id)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "tasks") as never)
    .executeTakeFirstOrThrow();
  return Number(row.count);
}
