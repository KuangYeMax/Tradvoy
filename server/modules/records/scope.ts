// 记录范围（P-08/P-12）：权限在服务端生效，列表、详情、改、删都按当前人的角色裁剪。
import type { ExpressionBuilder } from "kysely";
import { objectPermission, type ObjectKey } from "../../../shared/permissions.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";

type Row = { owner_id: string; created_by: string };

/** 能看到哪些记录：all 不加条件；own 只看自己负责的；none 直接拒绝。 */
export function viewFilter(auth: Auth, object: ObjectKey) {
  const scope = objectPermission(auth.permissions, object).view;
  if (scope === "none") throw new AppError("FORBIDDEN");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return <EB extends ExpressionBuilder<any, any>>(eb: EB) => (scope === "own" ? eb("owner_id", "=", auth.userId) : eb.lit(true));
}

export function assertCanCreate(auth: Auth, object: ObjectKey): void {
  if (!objectPermission(auth.permissions, object).create) throw new AppError("FORBIDDEN");
}

export function assertCanEdit(auth: Auth, object: ObjectKey, row: Row): void {
  const s = objectPermission(auth.permissions, object).edit;
  if (s === "all" || (s === "own" && row.owner_id === auth.userId)) return;
  throw new AppError("FORBIDDEN");
}

export function assertCanDelete(auth: Auth, object: ObjectKey, row: Row): void {
  const s = objectPermission(auth.permissions, object).delete;
  if (s === "all" || (s === "own" && row.owner_id === auth.userId) || (s === "created" && row.created_by === auth.userId)) return;
  throw new AppError("FORBIDDEN");
}
