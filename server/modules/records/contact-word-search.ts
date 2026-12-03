import { sql, type SqlBool } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { namePattern } from "./name-search.ts";
import { relatedCompanySearch } from "./related-company-search.ts";
import { relatedViewFilter } from "./scope.ts";
import { searchWords } from "./search-words.ts";

export function contactWordSearch(trx: Trx, auth: Auth, query: string) {
  if (!auth.tenantId) return;
  const words = searchWords(query);
  // 在同一 SQL 里只展开一个候选集合，避免热门词各自扫一遍成千上万的关联公司。
  const indexed = words.filter((word) => [...word].length >= 3).sort((a, b) => [...b].length - [...a].length);
  if (!indexed.length) return;
  const seeds = relatedCompanySearch(trx, auth, "contacts", indexed[0]);
  if (!seeds) return;
  const visibleCompany = trx
    .selectFrom("app.companies")
    .select("id")
    .where("id", "=", sql.ref<string>("app.contacts.company_id"))
    .where("tenant_id", "=", auth.tenantId)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "companies") as never);
  const exact = words.map((word) => {
    const p = namePattern(word);
    return sql`(name ILIKE ${p} OR email::text ILIKE ${p} OR phone ILIKE ${p} OR linkedin ILIKE ${p}
      OR EXISTS (${visibleCompany.where("name", "ilike", p)}))`;
  });
  return { candidates: seeds.candidates, exact: sql<SqlBool>`(${sql.join(exact, sql` AND `)})` };
}
