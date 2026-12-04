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
const companyNameKey = sql.ref("conversion_name_key");
const normalizedName = sql<string>`app.conversion_name(name)`;
const escapedContains = (term: string) => "%" + term.replace(/[\\%_]/g, "\\$&") + "%";

function reverseCompanyNames(company: string) {
  const characters = Array.from(company);
  // 常见公司名用有索引的精确匹配；过长的输入仍完整核对，不枚举无界子串或漏结果。
  if (characters.length > 40) return sql<SqlBool>`${companyNameKey} <> '' AND strpos(${company}, ${companyNameKey}) > 0`;
  const needles = new Set<string>();
  for (let i = 0; i < characters.length; i++) {
    let term = "";
    for (let end = i; end < characters.length; end++) {
      term += characters[end];
      needles.add(term);
    }
  }
  return sql<SqlBool>`${companyNameKey} = ANY(${[...needles]}::text[])`;
}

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
    ...(company ? [sql<SqlBool>`${companyNameKey} LIKE ${escapedContains(company)}`, reverseCompanyNames(company)] : []),
    ...(domain ? [sql<SqlBool>`lower(coalesce(website, '')) LIKE ${escapedContains(domain)}`] : []),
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
  // 邮箱和电话先由联系人索引收窄。每条候选都用本租户主键核对所属公司的实际可见性。
  const visibleCompany = companies
    .select(sql<number>`1`.as("allowed"))
    .whereRef("app.companies.id", "=", sql.ref("app.contacts.company_id"))
    .limit(1)
    .as("visible_company");
  const contacts = trx
    .selectFrom("app.contacts")
    .innerJoinLateral(visibleCompany, (join) => join.onTrue())
    .select(["id", "name", "company_id as companyId", "updated_at as updatedAt"])
    .where("tenant_id", "=", auth.tenantId)
    .where("deleted_at", "is", null)
    .where(relatedViewFilter(auth, "contacts") as never)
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
  const emailMatches = contacts
    .where("conversion_email_key", "is not", null)
    .where(sql<SqlBool>`conversion_email_key = app.lead_rule_email_key(${email}::text)`)
    .where("email", "=", email);
  const branches = [
    ...(email ? [emailMatches] : []),
    ...(phone ? [phoneMatches] : []),
    ...(name && matchingCompanyIds.length ? [contacts.where("company_id", "in", matchingCompanyIds).where(sql<SqlBool>`${normalizedName} = ${name}`)] : []),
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
