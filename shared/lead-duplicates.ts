export const duplicateReasons = ["email", "phone", "linkedin", "person"] as const;
export type DuplicateReason = (typeof duplicateReasons)[number];
export type LeadDuplicate = { id: string; name: string; company: string | null; matched: DuplicateReason[] };
