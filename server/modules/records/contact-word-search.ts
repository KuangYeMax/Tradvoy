import { sql, type RawBuilder, type SqlBool } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { nameGram, namePattern } from "./name-search.ts";
import { relatedCompanySearch } from "./related-company-search.ts";
import { relatedViewFilter } from "./scope.ts";
import type { SnapshotCount } from "./snapshot-count.ts";
import { searchWords } from "./search-words.ts";

const MAX_SEARCH_CANDIDATES = 256;

async function shortlist(trx: Trx, auth: Auth, seeds: NonNullable<ReturnType<typeof relatedCompanySearch>>[], cache?: SnapshotCount) {
  const probes = seeds.map(
    (seed, i) => sql`SELECT ${i}::int AS i, count(*)::int AS n
    FROM (SELECT 1 FROM ${seed.probeCandidates} AS hits LIMIT ${MAX_SEARCH_CANDIDATES + 1}) cap`,
  );
  const pick = sql<{ i: number }>`SELECT i FROM (${sql.join(probes, sql` UNION ALL `)}) probes
    WHERE n <= ${MAX_SEARCH_CANDIDATES} ORDER BY n, i LIMIT 1`;
  const run = async () => (await pick.execute(trx)).rows[0]?.i ?? -1;
  const i = await (cache ? cache.contactSearch(trx, auth, pick.compile(trx), run, true) : run());
  return i >= 0 ? seeds[i]?.candidates : undefined;
}

export async function contactWordSearch(trx: Trx, auth: Auth, query: string, cache?: SnapshotCount) {
  if (!auth.tenantId) return;
  const words = searchWords(query);
  if (!words.length) return;
  const shortOnly = words.every((word) => [...word].length < 3);
  // 探针只选执行计划，不截断最终结果；每个词都可作为候选的必要条件。
  const seeds = words.map((word) => relatedCompanySearch(trx, auth, "contacts", word)!);
  const candidates: RawBuilder<unknown> | undefined = await shortlist(trx, auth, seeds, cache);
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
  return { candidates, exact: sql<SqlBool>`(${sql.join(exact, sql` AND `)})` };
}
