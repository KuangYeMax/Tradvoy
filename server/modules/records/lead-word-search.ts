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
  const indexed = words.filter((s) => [...s].length >= 3);
  if (!indexed.length) return;
  // 长词先筛候选；其他长词用同租户同记录键相交，短词留给回表判断。
  const seed = [...indexed].sort((a, b) => [...b].length - [...a].length)[0];
  const required = indexed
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
    candidates: sql`(SELECT i.tenant_id,i.record_id FROM app.leads_lookup_grams i
      WHERE i.tenant_id=(SELECT app.tenant_id()) AND i.gram=${nameGram(seed)}
      ${sql.join(required, sql` `)})`,
    exact: sql<SqlBool>`(${sql.join(checks, sql` AND `)})`,
  };
}
