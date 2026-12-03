import { sql, type SqlBool } from "kysely";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { normalizePhone } from "../../../shared/phone.ts";
import { namePattern } from "./name-search.ts";

// 用多个不重合或部分重合的三字键约束同一候选，短词只需要一个。原字符串仍须完整复核。
const grams = (value: string) => {
  const normalized = sql`lower(${value}::text)`;
  return [sql`left(${normalized}, 3)`, sql`substr(${normalized}, greatest(length(${normalized}) / 2, 1), 3)`, sql`right(${normalized}, 3)`];
};

export function contactSearch(object: ObjectKey, query: string) {
  if (object !== "leads" && object !== "contacts") return undefined;
  const table = object === "leads" ? sql`app.leads_lookup_grams` : sql`app.contacts_lookup_grams`;
  const candidates = (probes: string[]) =>
    sql`(${sql.join(
      [...new Set(probes)].map((probe) => {
        const [first, middle, last] = grams(probe);
        return sql`SELECT i.tenant_id, i.record_id FROM ${table} i
        WHERE i.tenant_id = (SELECT app.tenant_id()) AND i.gram = ${first}
          AND EXISTS (SELECT 1 FROM ${table} m WHERE m.tenant_id = i.tenant_id AND m.record_id = i.record_id AND m.gram = ${middle})
          AND EXISTS (SELECT 1 FROM ${table} l WHERE l.tenant_id = i.tenant_id AND l.record_id = i.record_id AND l.gram = ${last})`;
      }),
      sql` UNION `,
    )})`;
  const name = sql`name ILIKE ${namePattern(query)}`;
  if (/^[^\s@]*@[^\s@]+$/u.test(query) && [...query].length >= 3) {
    return { candidates: candidates([query]), exact: sql<SqlBool>`(${name} OR (email IS NOT NULL AND email::text ILIKE ${namePattern(query)}))` };
  }
  const input = query.replace(/[^0-9]/g, "");
  if (!/^[\d\s+().-]{5,}$/u.test(query) || input.length < 5) return undefined;
  const normalized = normalizePhone(query);
  const canonical = normalized.replace(/[^0-9]/g, "");
  const digits = [input, canonical].filter((n) => n.length >= 5);
  const options = digits.map((n) => namePattern(n));
  if (!normalized.startsWith("+") && /^0\d{9,11}$/.test(canonical)) {
    // 老库的中国国际写法可能省略国内前导 0；只比较有国家区号前缀的完整候选。
    digits.push("86" + canonical.slice(1), "0086" + canonical.slice(1));
    options.push(...digits.slice(-2).map((n) => n + "%"));
  }
  const predicates = options.map((probe) => sql`app.contact_search_digits(phone) LIKE ${probe}`);
  return {
    candidates: candidates([query, ...digits]),
    exact: sql<SqlBool>`(${name} OR (phone IS NOT NULL AND (${sql.join(predicates, sql` OR `)})))`,
  };
}
