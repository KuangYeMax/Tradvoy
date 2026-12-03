// 四类记录页面的配置：列表列、看板字段、详情卡片分组、新建表单字段。字段本身来自 shared/objects.ts（前后端同一份）。
import { objects, type FieldDef } from "../../../shared/objects";
import type { ObjectKey } from "../../../shared/permissions";

export type RecordObject = "leads" | "companies" | "contacts" | "opportunities";
export const recordObjects: RecordObject[] = ["leads", "companies", "contacts", "opportunities"];

/** 详情右侧卡片；company 是从所属公司带出来的字段（原版「所属公司」卡片）。 */
type Card = { title: string; fields: string[]; company?: string[] };
type UiConfig = {
  /** 列表默认列（原版快照的表头顺序） */
  columns: string[];
  /** 列表里列名和字段名不同的（原版用词） */
  columnTitle?: Record<string, string>;
  /** 看板按哪个字段分列；没有就不出看板切换 */
  board?: string;
  /** 默认打开列表还是看板 */
  defaultMode: "list" | "kanban";
  /** 名称列 / 标题里跟在名字后面的字段（线索：姓名 / 公司；联系人：姓名 / 所属公司） */
  subtitle?: string;
  /** 标题里放在名字前面的关联字段（商机：公司 / 商机名） */
  titlePrefix?: string;
  /** 详情右侧卡片 */
  cards: Card[];
  /** 详情正文里的长文本 */
  body?: string;
  /** 新建表单的字段 */
  form: string[];
  /** 详情页签 */
  tabs: string[];
  /** 可分组的字段（列表分组） */
  groupable: string[];
  /** 快速筛选里的字段 */
  filters: string[];
};

export const ui: Record<RecordObject, UiConfig> = {
  leads: {
    columns: ["name", "jobTitle", "country", "statusId", "source", "ownerId", "updatedAt"],
    columnTitle: { name: "records.nameCompany" },
    board: "statusId",
    defaultMode: "list",
    subtitle: "company",
    cards: [
      { title: "records.detail.overview", fields: ["ownerId", "statusId", "invalidReasonId", "source", "createdAt", "updatedAt"] },
      { title: "records.detail.person", fields: ["name", "gender", "jobTitle", "phone", "email", "linkedin"] },
      {
        title: "records.detail.company",
        fields: ["company", "website", "industry", "employees", "annualRevenue", "_address", "companyDescription"],
      },
    ],
    body: "message",
    form: ["name", "company", "email", "phone", "jobTitle", "country", "source", "ownerId", "message"], // 状态固定新线索（L-03）
    tabs: ["activity", "tasks", "mail", "whatsapp", "attachments"],
    groupable: ["statusId", "source", "ownerId", "country", "industry"],
    filters: ["statusId", "source", "ownerId"],
  },
  companies: {
    columns: ["name", "statusId", "type", "industry", "employees", "country", "source", "ownerId", "updatedAt"],
    board: "statusId",
    defaultMode: "list",
    cards: [
      { title: "records.detail.overview", fields: ["ownerId", "statusId", "churnReasonId", "type", "source", "createdAt", "updatedAt"] },
      { title: "records.detail.profile", fields: ["website", "linkedin", "industry", "employees", "annualRevenue", "_address"] },
    ],
    body: "description",
    form: ["name", "website", "industry", "country", "source", "statusId", "type", "ownerId", "description"],
    tabs: ["activity", "tasks", "mail", "whatsapp", "contacts", "opportunities", "attachments"],
    groupable: ["statusId", "type", "industry", "source", "ownerId", "country"],
    filters: ["statusId", "type", "source", "ownerId"],
  },
  contacts: {
    columns: ["name", "companyId", "jobTitle", "email", "phone", "employed", "ownerId"],
    columnTitle: { companyId: "records.companyOf" },
    defaultMode: "list",
    subtitle: "companyId",
    cards: [
      { title: "records.detail.overview", fields: ["ownerId", "source", "createdAt", "updatedAt"] },
      { title: "records.detail.personal", fields: ["gender", "phone", "email", "linkedin"] },
      {
        title: "records.companyOf",
        fields: ["companyId", "jobTitle", "primary", "employed"],
        company: ["statusId", "website", "linkedin", "industry", "employees", "annualRevenue", "_address"],
      },
    ],
    form: ["name", "companyId", "jobTitle", "email", "phone", "gender", "ownerId"],
    tabs: ["activity", "mail", "whatsapp", "opportunities"],
    groupable: ["companyId", "employed", "ownerId", "gender"],
    filters: ["employed", "ownerId", "gender"],
  },
  opportunities: {
    columns: ["name", "companyId", "stageId", "businessType", "amount", "expectedCloseAt", "ownerId"],
    columnTitle: { companyId: "records.companyOf" },
    board: "stageId",
    defaultMode: "kanban",
    titlePrefix: "companyId",
    cards: [
      {
        title: "records.detail.overview",
        fields: [
          "ownerId",
          "stageId",
          "businessType",
          "amount",
          "expectedCloseAt",
          "source",
          "lostReasonId",
          "pauseReasonId",
          "resumeAt",
          "createdAt",
          "updatedAt",
        ],
      },
      {
        title: "records.companyOf",
        fields: ["companyId"],
        company: ["statusId", "website", "linkedin", "industry", "employees", "annualRevenue", "_address", "description"],
      },
    ],
    body: "description",
    form: ["name", "companyId", "amount", "currency", "expectedCloseAt", "stageId", "businessType", "source", "ownerId", "description"],
    tabs: ["activity", "tasks", "mail", "whatsapp", "contacts", "attachments"],
    groupable: ["stageId", "businessType", "source", "ownerId", "companyId"],
    filters: ["stageId", "businessType", "source", "ownerId"],
  },
};

const SYSTEM: Record<string, FieldDef> = {
  createdAt: { key: "createdAt", column: "created_at", type: "datetime", readOnly: true },
  updatedAt: { key: "updatedAt", column: "updated_at", type: "datetime", readOnly: true },
  createdBy: { key: "createdBy", column: "created_by", type: "user", readOnly: true },
};

export function fieldOf(object: ObjectKey, key: string): FieldDef {
  const f = objects[object].fields.find((x) => x.key === key) ?? SYSTEM[key];
  if (!f) throw new Error(`未登记的字段 ${object}.${key}`);
  return f;
}

export const isRecordObject = (s: string | undefined): s is RecordObject => recordObjects.includes(s as RecordObject);
export const milestoneOfTab: Record<string, string> = { tasks: "M1", mail: "M3", whatsapp: "M5", attachments: "M2" };
