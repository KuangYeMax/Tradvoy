export const conversionSuggestionLimit = 12;

export const companyConversionFields = [
  "name",
  "website",
  "industry",
  "employees",
  "annualRevenue",
  "currency",
  "country",
  "state",
  "city",
  "address",
  "description",
  "source",
  "ownerId",
] as const;
export const contactConversionFields = ["name", "gender", "phone", "email", "linkedin", "jobTitle", "source", "ownerId"] as const;
export const opportunityConversionFields = ["name", "amount", "currency", "expectedCloseAt"] as const;
export const conversionValuePresent = (value: unknown) => value !== undefined && value !== null && value !== "";

export function leadConversionProposal(lead: Record<string, unknown>): { company: Record<string, unknown>; contact: Record<string, unknown> } {
  const inherited = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, lead[k]]));
  return {
    company: { ...inherited(companyConversionFields), name: lead.company, description: lead.companyDescription },
    contact: { ...inherited(contactConversionFields), gender: lead.gender ?? "unknown" },
  };
}

export type LeadConversionAccess = { execute: boolean; company: boolean; contact: boolean; opportunity: boolean };
