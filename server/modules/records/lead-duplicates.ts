import { sql, type RawBuilder, type SqlBool } from "kysely";
import { duplicateReasons, type DuplicateReason, type LeadDuplicate } from "../../../shared/lead-duplicates.ts";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import type { RawRow } from "./repo.ts";
import { viewFilter } from "./scope.ts";

const email = sql<string | null>`duplicate_email_key`;
const phone = sql<string | null>`duplicate_phone_key`;
const linkedin = sql<string | null>`duplicate_linkedin_key`;
const name = sql<string | null>`duplicate_person_key`;
const company = sql<string | null>`duplicate_company_key`;

export async function findLeadDuplicates(trx: Trx, auth: Auth & { tenantId: string }, row: RawRow): Promise<LeadDuplicate[]> {
  if (row.converted_at || typeof row.status_id !== "string") return [];
  const tenant = auth.tenantId;
  const view = viewFilter(auth, "leads");
  const open = trx.selectFrom("app.options").select("id").where("tenant_id", "=", tenant).where("set_key", "=", "leadStatus").where("kind", "=", "open");
  const source = {
    email: typeof row.duplicate_email_key === "string" ? row.duplicate_email_key : null,
    phone: typeof row.duplicate_phone_key === "string" ? row.duplicate_phone_key : null,
    linkedin: typeof row.duplicate_linkedin_key === "string" ? row.duplicate_linkedin_key : null,
    name: typeof row.duplicate_person_key === "string" ? row.duplicate_person_key : null,
    company: typeof row.duplicate_company_key === "string" ? row.duplicate_company_key : null,
  };
  const checks: Partial<Record<DuplicateReason, RawBuilder<SqlBool>>> = {};
  if (source.email) checks.email = sql<SqlBool>`${email} IS NOT NULL AND ${email} = ${source.email}`;
  if (source.linkedin) checks.linkedin = sql<SqlBool>`${linkedin} IS NOT NULL AND ${linkedin} = ${source.linkedin}`;
  if (source.name && source.company) checks.person = sql<SqlBool>`${company} IS NOT NULL AND ${name} = ${source.name} AND ${company} = ${source.company}`;
  if (source.phone) {
    // 反向数字串：较长号码走前缀范围，较短号码走等值；不足七位不比较。
    const prefix = source.phone;
    const shorter = Array.from({ length: prefix.length - 7 }, (_, i) => prefix.slice(0, i + 7));
    const exact = shorter.length ? sql` OR ${phone} = ANY(${shorter}::text[])` : sql``;
    checks.phone = sql<SqlBool>`${phone} IS NOT NULL AND ((${phone} >= ${prefix} AND ${phone} < ${prefix + ":"})${exact})`;
  }
  const active = duplicateReasons.filter((reason) => checks[reason] !== undefined);
  if (!active.length) return [];
  const rows = await trx
    .selectFrom("app.leads")
    .select(["id", "name", "company"])
    .select(duplicateReasons.map((reason) => (checks[reason] ?? sql<SqlBool>`false`).as(reason)))
    .where("tenant_id", "=", tenant)
    .where("deleted_at", "is", null)
    .where("id", "!=", row.id)
    .where("converted_at", "is", null)
    .where("status_id", "in", open)
    .where(sql<SqlBool>`${row.status_id}::uuid IN (${open})`)
    .where(view)
    .where((eb) => eb.or(active.map((reason) => checks[reason]!)))
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .limit(5)
    .execute();
  return rows.map((candidate) => ({
    id: candidate.id,
    name: candidate.name,
    company: candidate.company,
    matched: active.filter((reason) => candidate[reason] === true),
  }));
}
