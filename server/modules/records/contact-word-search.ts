import { sql, type SqlBool } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { nameGram, namePattern } from "./name-search.ts";
import { relatedCompanySearch } from "./related-company-search.ts";
import { relatedViewFilter } from "./scope.ts";
import { searchWords } from "./search-words.ts";

export function contactWordSearch(trx: Trx, auth: Auth, query: string) {
  if (!auth.tenantId) return;
  const words = searchWords(query);
  // 在同一 SQL 里只展开一个候选集合，避免热门词各自扫一遍成千上万的关联公司。
  const indexed = words.filter((word) => [...word].length >= 3).sort((a, b) => [...b].length - [...a].length);
  const shortOnly = !indexed.length;
  const seed = indexed[0] ?? [...words].sort((a, b) => [...b].length - [...a].length)[0];
  if (!seed) return;
  const seeds = relatedCompanySearch(trx, auth, "contacts", seed);
  if (!seeds) return;
  const visibleCompany = trx
    .selectFrom("app.companies")
    .select("id")
    .where("id", "=", sql.ref<string>("app.contacts.company_id"))
    .where("tenant_id", "=", auth.tenantId)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "companies") as never);
  const exact = words.map((word) => {
    if (shortOnly) {
      const gram = nameGram(word);
      const companyGram = sql<SqlBool>`EXISTS (SELECT 1 FROM app.company_name_grams c
        WHERE c.tenant_id = app.companies.tenant_id AND c.company_id = app.companies.id AND c.gram = ${gram} OFFSET 0)`;
      return sql`(EXISTS (SELECT 1 FROM app.contacts_lookup_grams g WHERE g.tenant_id=app.contacts.tenant_id
        AND g.record_id=app.contacts.id AND g.gram=${gram}) OR EXISTS (${visibleCompany.where(companyGram).offset(0)}))`;
    }
    const p = namePattern(word);
    return sql`(name ILIKE ${p} OR email::text ILIKE ${p} OR phone ILIKE ${p} OR linkedin ILIKE ${p}
      OR EXISTS (${visibleCompany.where("name", "ilike", p)}))`;
  });
  return { candidates: seeds.candidates, probeCandidates: seeds.probeCandidates, shortOnly, exact: sql<SqlBool>`(${sql.join(exact, sql` AND `)})` };
}
