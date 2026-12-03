// Kysely 表类型：和 db/migrations 一一对应（列名保持 snake_case）。numeric 以字符串返回，避免金额精度丢失。
import type { ColumnType, Generated } from "kysely";

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>; // 有默认值的时间列插入时可省略
type Json<T = Record<string, unknown>> = ColumnType<T, T | string | undefined, T | string>;
type Num = ColumnType<string | null, string | number | null | undefined, string | number | null>;

interface TenantScoped {
  tenant_id: string;
  id: Generated<string>;
}

interface RecordBase extends TenantScoped {
  name: string;
  owner_id: string;
  custom: Json;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  deleted_at: Timestamp | null;
  deleted_by: string | null;
}

export interface TenantsTable {
  id: Generated<string>;
  no: Generated<number>;
  name: string;
  default_locale: Generated<string>;
  time_zone: Generated<string>;
  currency: Generated<string>;
  status: Generated<"active" | "disabled">;
  address: Generated<string>;
  tax_id: Generated<string>;
  logo_attachment_id: string | null;
  approvals_enabled: Generated<boolean>;
  settings: Json;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface UsersTable {
  id: Generated<string>;
  email: string;
  username: string | null;
  name: string;
  locale: string | null;
  appearance: Json;
  is_platform_admin: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DataRulesTable extends TenantScoped {
  kind: string;
  key: string;
  name: string;
  object: string;
  slot: number;
  ops: Json;
  enabled: Generated<boolean>;
  version: Generated<number>;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface RolesTable extends TenantScoped {
  key: string;
  name: string;
  builtin: Generated<boolean>;
  permissions: Json;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MembershipsTable {
  tenant_id: string;
  user_id: string;
  role_id: string;
  status: Generated<"active" | "disabled">;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface InvitationsTable extends TenantScoped {
  email: string;
  role_id: string;
  token_hash: string;
  invited_by: string | null;
  created_at: Timestamp;
  expires_at: Timestamp;
  accepted_at: Timestamp | null;
  revoked_at: Timestamp | null;
}

export interface ApiKeysTable extends TenantScoped {
  user_id: string;
  name: string;
  token_hash: string;
  last4: string;
  created_at: Timestamp;
  last_used_at: Timestamp | null;
  expires_at: Timestamp | null;
  revoked_at: Timestamp | null;
}

export interface AuditLogTable {
  tenant_id: string;
  id: Generated<number>;
  actor_id: string | null;
  action: string;
  object: string;
  record_id: string | null;
  changes: Json;
  request_id: string | null;
  at: Timestamp;
}

export interface AttachmentsTable extends TenantScoped {
  object: string;
  record_id: string | null;
  file_name: string;
  mime: string;
  size: number;
  storage_key: string;
  created_by: string | null;
  created_at: Timestamp;
}

export interface OptionsTable extends TenantScoped {
  set_key: string;
  key: string;
  label: Generated<string>;
  labels: Json<Record<string, string>>;
  color: Generated<string>;
  sort: Generated<number>;
  builtin: Generated<boolean>;
  kind: Generated<string>;
  probability: Num;
  archived_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface LeadsTable extends RecordBase {
  company: string | null;
  phone: string | null;
  email: string | null;
  linkedin: string | null;
  job_title: string | null;
  gender: string | null;
  source: string;
  status_id: string;
  invalid_reason_id: string | null;
  employees: string | null;
  currency: string | null;
  annual_revenue: Num;
  industry: string | null;
  website: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  message: string | null;
  company_description: string | null;
  converted_company_id: string | null;
  converted_contact_id: string | null;
  converted_opportunity_id: string | null;
  converted_at: Timestamp | null;
}

export interface CompaniesTable extends RecordBase {
  source: string;
  status_id: string;
  churn_reason_id: string | null;
  type: string | null;
  employees: string | null;
  currency: string | null;
  annual_revenue: Num;
  industry: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  website: string | null;
  linkedin: string | null;
  description: string | null;
  starred_by: Generated<string[]>;
}

export interface ContactsTable extends RecordBase {
  company_id: string;
  phone: string | null;
  email: string | null;
  linkedin: string | null;
  job_title: string | null;
  source: string | null;
  gender: Generated<string>;
  employed: Generated<boolean>;
  is_primary: Generated<boolean>;
}

export interface OpportunitiesTable extends RecordBase {
  company_id: string;
  stage_id: string;
  amount: Num;
  currency: string;
  expected_close_at: ColumnType<string | null, string | null | undefined, string | null>;
  source: string;
  business_type: string | null;
  description: string | null;
  lost_reason_id: string | null;
  pause_reason_id: string | null;
  resume_at: ColumnType<string | null, string | null | undefined, string | null>;
  closed_at: Timestamp | null;
}

export interface OpportunityContactsTable {
  tenant_id: string;
  opportunity_id: string;
  contact_id: string;
  role_id: string | null;
}

export interface TasksTable extends RecordBase {
  status: Generated<"open" | "completed" | "cancelled">;
  due_at: Timestamp | null;
  due_all_day: Generated<boolean>;
  lead_id: string | null;
  company_id: string | null;
  opportunity_id: string | null;
  description: string | null;
  result: string | null;
}

export interface TaskParticipantsTable {
  tenant_id: string;
  task_id: string;
  user_id: string;
}

export interface ApprovalsTable extends RecordBase {
  opportunity_id: string;
  topic: string;
  status: Generated<string>;
  approver_id: string | null;
  description: string | null;
  decision_note: string | null;
  submitted_at: Timestamp | null;
  decided_at: Timestamp | null;
}

export interface SavedViewsTable extends TenantScoped {
  object: string;
  name: string;
  icon: Generated<string>;
  visibility: Generated<string>;
  state: Json;
  sort: Generated<number>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CommentsTable extends TenantScoped {
  object: string;
  record_id: string;
  body: string;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  deleted_at: Timestamp | null;
}

export interface CustomFieldDefsTable extends TenantScoped {
  object: string;
  key: string;
  name: string;
  description: Generated<string>;
  type: string;
  required: Generated<boolean>;
  default_value: Json<unknown> | null;
  config: Json;
  unique_value: Generated<boolean>;
  sort: Generated<number>;
  disabled_at: Timestamp | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DB {
  "app.tenants": TenantsTable;
  "app.users": UsersTable;
  "app.roles": RolesTable;
  "app.data_rules": DataRulesTable;
  "app.data_rule_members": { tenant_id: string; rule_id: string; user_id: string };
  "app.data_rule_roles": { tenant_id: string; rule_id: string; role_id: string };
  "app.memberships": MembershipsTable;
  "app.invitations": InvitationsTable;
  "app.api_keys": ApiKeysTable;
  "app.audit_log": AuditLogTable;
  "app.attachments": AttachmentsTable;
  "app.options": OptionsTable;
  "app.leads": LeadsTable;
  "app.companies": CompaniesTable;
  "app.contacts": ContactsTable;
  "app.opportunities": OpportunitiesTable;
  "app.opportunity_contacts": OpportunityContactsTable;
  "app.tasks": TasksTable;
  "app.task_participants": TaskParticipantsTable;
  "app.approvals": ApprovalsTable;
  "app.comments": CommentsTable;
  "app.saved_views": SavedViewsTable;
  "app.custom_field_defs": CustomFieldDefsTable;
}
