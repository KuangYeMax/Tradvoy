import { sql, type SqlBool } from "kysely";
import { nameGram, namePattern } from "./name-search.ts";

const wordBreak = /[\s,，、;；/|()（）[\]【】%_\\]+/u;
const columns = [sql`name`, sql`company`, sql`email::text`, sql`phone`, sql`website`, sql`linkedin`] as const;

export function leadWordSearch(query: string) {
  const words = [
    ...new Set(
      query
        .split(wordBreak)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 8);
  if (!words.length) return;
  // 优先用长词筛候选；仅一两个字时仍走同一个租户索引，同一记录再确认每个词。
  const seed = [...words].sort((a, b) => [...b].length - [...a].length)[0];
  const required = words
    .filter((s) => s !== seed)
    .map(
      (s) =>
        sql`AND EXISTS (SELECT 1 FROM app.leads_lookup_grams AS g
      WHERE g.tenant_id=i.tenant_id AND g.record_id=i.record_id AND g.gram=${nameGram(s)})`,
    );
  const checks = words.map((word) => {
    const pattern = namePattern(word);
    return sql`(${sql.join(
      columns.map((column) => sql`${column} ILIKE ${pattern}`),
      sql` OR `,
    )})`;
  });
  return {
    shortOnly: words.every((word) => [...word].length <= 2),
    candidates: sql`(SELECT i.tenant_id,i.record_id FROM app.leads_lookup_grams i
      WHERE i.tenant_id=(SELECT app.tenant_id()) AND i.gram=${nameGram(seed)}
      ${sql.join(required, sql` `)})`,
    exact: sql<SqlBool>`(${sql.join(checks, sql` AND `)})`,
  };
}
