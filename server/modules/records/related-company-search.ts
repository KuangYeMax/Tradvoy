import { sql, type SqlBool } from "kysely";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { nameGram, namePattern } from "./name-search.ts";
import { canReadAll, relatedViewFilter } from "./scope.ts";

export function relatedCompanySearch(trx: Trx, auth: Auth, object: ObjectKey, query: string) {
  const short = [...query].length < 3;
  if ((object !== "contacts" && object !== "opportunities") || !query || (short && object !== "contacts") || !auth.tenantId) return;
  const tenant = auth.tenantId;
  const gram = nameGram(query);
  const pattern = namePattern(query);
  const companies = trx
    .selectFrom("app.companies")
    .select(["id", "tenant_id"])
    .whereRef("app.companies.id", "=", sql.ref("company_seed.company_id"))
    .where("app.companies.tenant_id", "=", tenant)
    .where("deleted_at", "is", null)
    .where("name", "ilike", pattern)
    .where(canReadAll(auth, "companies") ? sql<SqlBool>`true` : (relatedViewFilter(auth, "companies") as never))
    .offset(0);
  // The outer lookup still applies record visibility. Never copy/expand names for inaccessible companies.
  const own =
    object === "opportunities"
      ? sql`SELECT tenant_id, opportunity_id AS record_id FROM app.opportunity_name_grams WHERE tenant_id = ${tenant} AND gram = ${gram}`
      : sql`SELECT tenant_id, record_id FROM app.contacts_lookup_grams WHERE tenant_id = ${tenant} AND gram = ${gram}`;
  const records = object === "opportunities" ? sql`app.opportunities` : sql`app.contacts`;
  const companyNameMatches = sql`SELECT c.id FROM app.company_name_grams company_seed
    CROSS JOIN LATERAL (${companies}) c
    WHERE company_seed.tenant_id = ${tenant} AND company_seed.gram = ${gram}`;
  const related = sql`SELECT r.tenant_id, r.id AS record_id FROM (${companyNameMatches}) visible_company
      CROSS JOIN LATERAL (SELECT tenant_id, id FROM ${records} WHERE tenant_id = ${tenant}
        AND company_id = visible_company.id AND deleted_at IS NULL OFFSET 0) r`;
  return {
    candidates: sql`(${own} UNION ${related})`,
    probeCandidates: sql`(${own} UNION ALL ${related})`,
    exact: sql<SqlBool>`(name ILIKE ${pattern} OR company_id IN (${companyNameMatches}))`,
  };
}
