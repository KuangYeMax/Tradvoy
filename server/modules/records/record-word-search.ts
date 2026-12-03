import { sql, type SqlBool } from "kysely";
import type { Auth } from "../../http/env.ts";
import { companyProbeCache, MAX_COMPANY_WORD_KEYS } from "./company-word-cache.ts";
import type { Trx } from "../../db/tx.ts";
import { nameGram, namePattern } from "./name-search.ts";

import { searchWords } from "./search-words.ts";

const searchFields = {
  leads: { table: sql`app.leads_lookup_grams`, columns: [sql`name`, sql`company`, sql`email::text`, sql`phone`, sql`website`, sql`linkedin`] },
  companies: { table: sql`app.company_lookup_grams`, columns: [sql`name`, sql`website`, sql`linkedin`] },
} as const;

async function companySeed(trx: Trx, auth: Auth, words: string[]) {
  // 用租户索引各看少量键；命中少的线索缩小后续回表。探针只选计划，不是结果上限。
  const probes = words.map(
    (word, index) => sql`
    SELECT ${index}::int AS i, count(*)::int AS n
    FROM (SELECT 1 FROM app.company_lookup_grams
          WHERE tenant_id = (SELECT app.tenant_id()) AND gram = ${nameGram(word)}
          LIMIT ${MAX_COMPANY_WORD_KEYS + 1}) bounded`,
  );
  const choose = sql<{ i: number }>`
    SELECT i FROM (${sql.join(probes, sql` UNION ALL `)}) seeds
    WHERE n <= ${MAX_COMPANY_WORD_KEYS} ORDER BY n, i LIMIT 1
  `;
  const i = await companyProbeCache.get(trx, auth, choose.compile(trx), async () => (await choose.execute(trx)).rows[0]?.i ?? -1, true);
  return words[i];
}

export async function recordWordSearch(trx: Trx, auth: Auth, object: keyof typeof searchFields, query: string) {
  const { table, columns } = searchFields[object];
  const words = searchWords(query, object === "companies");
  if (!words.length) return;
  const sparse = object === "companies" ? await companySeed(trx, auth, words) : undefined;
  // 线索保持原计划；公司宽候选不逐条回表，小候选优先取选择性最高的词。
  const seed = sparse ?? [...words].sort((a, b) => [...b].length - [...a].length)[0];
  const required = words
    .filter((s) => s !== seed)
    .map(
      (s) =>
        sql`AND EXISTS (SELECT 1 FROM ${table} AS g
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
    companyNarrow: Boolean(sparse),
    shortOnly: words.every((word) => [...word].length <= 2),
    candidates: sql`(SELECT i.tenant_id,i.record_id FROM ${table} i
      WHERE i.tenant_id=(SELECT app.tenant_id()) AND i.gram=${nameGram(seed)}
      ${sql.join(required, sql` `)})`,
    exact: sql<SqlBool>`(${sql.join(checks, sql` AND `)})`,
  };
}
