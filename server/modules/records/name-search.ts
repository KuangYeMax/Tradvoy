import { sql } from "kysely";

export const MAX_LATERAL_OPPORTUNITY_MATCHES = 256;

export function namePattern(q: string): string {
  return `%${q.replace(/[%_\\]/g, "\\$&")}%`;
}

export function indexableName(q: string): boolean {
  return /[\p{Script=Han}A-Za-z0-9 ]{3}$/u.test(q) && !/[%_\\]/.test(q);
}

export const nameGram = (q: string) => sql<string>`right(lower(${q}::text), 3)`;
