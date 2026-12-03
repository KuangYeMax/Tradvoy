import { sql } from "kysely";

/** 只改变国家时清除旧省州。同国重复提交不丢数据，显式输入新省州随国家一起保存。 */
export function addressUpdate(values: Record<string, unknown>): Record<string, unknown> {
  if (values.country === undefined) return values;
  if (values.country === null) return { ...values, state: null };
  if (values.state !== undefined) return values;
  // 单条和批量用同一条 SQL 比较每行本来的国家，NULL 安全，不逐条更新。
  return { ...values, state: sql`CASE WHEN country IS DISTINCT FROM ${values.country}::text THEN NULL ELSE state END` };
}
