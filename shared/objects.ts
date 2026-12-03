// 记录对象的字段登记表：照 NocoCRM server/providers/crm/schema.ts 的 definitions。服务端据此生成查询和校验，前端据此画列表和表单。
import type { ObjectKey } from "./permissions.ts";

export type FieldType =
  "text" | "textarea" | "email" | "url" | "number" | "date" | "datetime" | "select" | "option" | "boolean" | "relation" | "country" | "subdivision" | "user";

export type FieldDef = {
  key: string;
  column: string;
  type: FieldType;
  required?: boolean;
  nonnegative?: boolean;
  /** select：固定取值；option：每家公司可配置的选项集（options.set_key） */
  values?: readonly string[];
  optionSet?: string;
  relation?: ObjectKey;
  readOnly?: boolean;
};

export const sources = ["website", "marketing", "exhibition", "search", "ai", "customerReferral", "employeeReferral", "partner", "outbound", "other"] as const;
export const industries = [
  "manufacturing",
  "technology",
  "telecommunications",
  "financialServices",
  "insurance",
  "healthcare",
  "pharmaceuticals",
  "retail",
  "wholesale",
  "foodAndBeverage",
  "agriculture",
  "energy",
  "construction",
  "realEstate",
  "automotive",
  "logistics",
  "hospitality",
  "media",
  "education",
  "professionalServices",
  "government",
  "nonprofit",
  "other",
] as const;
export const currencies = ["USD", "CNY", "EUR", "GBP", "JPY", "HKD", "SGD", "AUD", "CAD"] as const;
export const employeeRanges = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5000+"] as const;

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const f = (key: string, type: FieldType = "text", extra: Partial<FieldDef> = {}): FieldDef => ({ key, column: snake(key), type, ...extra });

const owner = f("ownerId", "user", { required: true });
const source = f("source", "select", { required: true, values: sources });
const person = [f("phone"), f("email", "email"), f("linkedin", "url"), f("jobTitle")];

export type ObjectDef = { key: ObjectKey; table: string; statusField?: string; columns: string[]; fields: FieldDef[] };

export const objects: Record<ObjectKey, ObjectDef> = {
  leads: {
    key: "leads",
    table: "app.leads",
    statusField: "statusId",
    columns: ["name", "company", "jobTitle", "country", "statusId", "source", "ownerId", "updatedAt"],
    fields: [
      f("name", "text", { required: true }),
      f("company"),
      ...person,
      f("gender", "select", { values: ["male", "female", "unknown"] }),
      owner,
      source,
      f("statusId", "option", { required: true, optionSet: "leadStatus" }),
      f("invalidReasonId", "option", { optionSet: "invalidReason" }),
      f("employees", "select", { values: employeeRanges }),
      f("currency", "select", { values: currencies }),
      f("annualRevenue", "number"),
      f("industry", "select", { values: industries }),
      f("website", "url"),
      f("country", "country"),
      f("state", "subdivision"),
      f("city"),
      f("address"),
      f("message", "textarea"),
      f("companyDescription", "textarea"),
    ],
  },
  companies: {
    key: "companies",
    table: "app.companies",
    statusField: "statusId",
    columns: ["name", "statusId", "type", "industry", "employees", "country", "source", "ownerId", "updatedAt"],
    fields: [
      f("name", "text", { required: true }),
      owner,
      source,
      f("statusId", "option", { required: true, optionSet: "companyStatus" }),
      f("churnReasonId", "option", { optionSet: "churnReason" }),
      f("type", "select", { values: ["direct", "partner", "reseller", "other"] }),
      f("employees", "select", { values: employeeRanges }),
      f("currency", "select", { values: currencies }),
      f("annualRevenue", "number"),
      f("industry", "select", { values: industries }),
      f("country", "country"),
      f("state", "subdivision"),
      f("city"),
      f("address"),
      f("website", "url"),
      f("linkedin", "url"),
      f("description", "textarea"),
    ],
  },
  contacts: {
    key: "contacts",
    table: "app.contacts",
    columns: ["name", "companyId", "jobTitle", "email", "phone", "employed", "ownerId"],
    fields: [
      f("name", "text", { required: true }),
      f("companyId", "relation", { required: true, relation: "companies" }),
      ...person,
      owner,
      { ...source, required: false },
      f("gender", "select", { required: true, values: ["male", "female", "unknown"] }),
      f("employed", "boolean"),
      { ...f("primary", "boolean"), column: "is_primary" },
    ],
  },
  opportunities: {
    key: "opportunities",
    table: "app.opportunities",
    statusField: "stageId",
    columns: ["name", "companyId", "stageId", "businessType", "amount", "expectedCloseAt", "ownerId"],
    fields: [
      f("name", "text", { required: true }),
      f("companyId", "relation", { required: true, relation: "companies" }),
      owner,
      f("stageId", "option", { required: true, optionSet: "stage" }),
      f("amount", "number", { nonnegative: true }),
      f("currency", "select", { required: true, values: currencies }),
      f("expectedCloseAt", "date"),
      source,
      f("businessType", "select", { values: ["newBusiness", "expansion", "crossSell", "renewal", "tender", "other"] }),
      f("description", "textarea"),
      f("lostReasonId", "option", { optionSet: "lostReason" }),
      f("pauseReasonId", "option", { optionSet: "pauseReason" }),
      f("resumeAt", "date"),
    ],
  },
  tasks: {
    key: "tasks",
    table: "app.tasks",
    statusField: "status",
    columns: ["name", "dueAt", "status", "companyId", "ownerId"],
    fields: [
      f("name", "text", { required: true }),
      owner,
      f("status", "select", { required: true, values: ["open", "completed", "cancelled"] }),
      f("dueAt", "datetime"),
      f("leadId", "relation", { relation: "leads" }),
      f("companyId", "relation", { relation: "companies" }),
      f("opportunityId", "relation", { relation: "opportunities" }),
      f("description", "textarea"),
      f("result", "textarea"),
    ],
  },
  approvals: {
    key: "approvals",
    table: "app.approvals",
    statusField: "status",
    columns: ["name", "opportunityId", "topic", "status", "ownerId", "approverId", "submittedAt"],
    fields: [
      f("name", "text", { required: true }),
      f("opportunityId", "relation", { required: true, relation: "opportunities" }),
      f("topic", "select", { required: true, values: ["discount", "paymentTerms", "contractTerms", "commitment", "other"] }),
      f("approverId", "user"),
      f("description", "textarea"),
    ],
  },
};

export const systemColumns = { id: "id", ownerId: "owner_id", createdBy: "created_by", createdAt: "created_at", updatedAt: "updated_at" } as const;
