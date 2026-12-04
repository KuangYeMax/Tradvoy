import { sql, type SqlBool } from "kysely";
import { conversionSuggestionLimit as LIMIT } from "../../../shared/lead-conversion.ts";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { nameGram } from "./name-search.ts";
import { getRecordForWrite } from "./repo.ts";
import { relatedViewFilter } from "./scope.ts";

const normal = (value: unknown) =>
  String(value ?? "")
    .replace(/[\s.,，。]/g, "")
    .toLowerCase();
const normalized = (column: "name") => sql<string>`lower(regexp_replace(${sql.ref(column)}, '[[:space:].,，。]+', '', 'g'))`;
const or = (parts: ReturnType<typeof sql<SqlBool>>[]) => (parts.length ? sql<SqlBool>`(${sql.join(parts, sql` OR `)})` : sql<SqlBool>`false`);

export async function leadConversionPreview(trx: Trx, auth: Auth & { tenantId: string }, id: string) {
  const source = await getRecordForWrite(trx, auth, "leads", id, "edit", false);
  if (source.converted_at) throw new AppError("RECORD_READONLY", { reason: "已转化的线索只读" });
  const name = normal(source.name);
  const company = normal(source.company);
  const email = String(source.email ?? "").toLowerCase();
  const domain = email.split("@")[1] ?? "";
  const phone = String(source.phone ?? "").replace(/\D/g, "");
  const companies = trx
    .selectFrom("app.companies")
    .where("tenant_id", "=", auth.tenantId)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "companies") as never);
  const companyTerms = [
    ...(company
      ? [
          sql<SqlBool>`length(${normalized("name")}) > 0 AND
      (strpos(${normalized("name")}, ${company}) > 0 OR strpos(${company}, ${normalized("name")}) > 0)`,
        ]
      : []),
    ...(domain ? [sql<SqlBool>`strpos(lower(coalesce(website, '')), ${domain}) > 0`] : []),
  ];
  const companySuggestions = await companies
    .select(["id", "name"])
    .where(or(companyTerms))
    .orderBy("updated_at", "desc")
    .orderBy("id", "desc")
    .limit(LIMIT)
    .execute();
  const matchingCompanyIds = companySuggestions.map((r) => r.id);
  // 分开走邮箱、电话 token、公司归属的索引；各分支先在真实可见范围取最新候选。
  const contacts = trx
    .selectFrom("app.contacts")
    .select(["id", "name", "company_id as companyId", "updated_at as updatedAt"])
    .where("tenant_id", "=", auth.tenantId)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "contacts") as never)
    .where("company_id", "in", companies.select("id"))
    .orderBy("updated_at", "desc")
    .orderBy("id", "desc")
    .limit(LIMIT);
  const phoneBase = contacts.where(sql<SqlBool>`app.contact_search_digits(phone) = ${phone}`);
  const phoneMatches =
    phone.length < 3
      ? phoneBase
      : phoneBase.where(sql<SqlBool>`id IN (
        SELECT record_id FROM app.contacts_lookup_grams WHERE tenant_id = ${auth.tenantId} AND gram = ${nameGram(phone)}
      )`);
  const branches = [
    ...(email ? [contacts.where("email", "=", email)] : []),
    ...(phone ? [phoneMatches] : []),
    ...(name && matchingCompanyIds.length ? [contacts.where("company_id", "in", matchingCompanyIds).where(sql<SqlBool>`${normalized("name")} = ${name}`)] : []),
  ];
  const contactSuggestions = branches.length
    ? (
        await sql<{ id: string; name: string; companyId: string }>`
    SELECT id, name, "companyId" FROM (${sql.join(
      branches.map((q) => sql`(${q})`),
      sql` UNION `,
    )}) AS visible_contacts
    ORDER BY "updatedAt" DESC, id DESC LIMIT ${LIMIT}
  `.execute(trx)
      ).rows
    : [];
  return { companies: companySuggestions, contacts: contactSuggestions };
}
