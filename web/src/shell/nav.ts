// 侧栏导航：原版的分组、顺序、图标照快照（12-商机-看板、24-设置-用户）；新增项按原型（00-core.js fixAppNav / fixSetNav）。
// 审批默认关：关着时不出现任何审批入口。二期功能（自定义对象、MCP、应用市场）不放入口。
export type NavItem = { label: string; to: string; icon: string; isNew?: boolean; when?: (ctx: NavContext) => boolean };
export type NavGroup = { label?: string; items: NavItem[] };
export type NavContext = { approvalsEnabled: boolean; isAdmin: boolean; isPlatformAdmin: boolean };

const approvals = (c: NavContext) => c.approvalsEnabled;

export const appNav: NavGroup[] = [
  {
    items: [
      { label: "工作台", to: "/", icon: "layout-dashboard" },
      { label: "收件箱", to: "/inbox", icon: "inbox" },
      { label: "任务", to: "/tasks", icon: "square-check-big" },
      { label: "审批", to: "/approvals", icon: "list-checks", when: approvals },
    ],
  },
  {
    label: "记录",
    items: [
      { label: "线索", to: "/leads", icon: "radar" },
      { label: "商机", to: "/opportunities", icon: "handshake" },
      { label: "公司", to: "/companies", icon: "building-2" },
      { label: "联系人", to: "/contacts", icon: "user-round" },
      { label: "报表", to: "/reports", icon: "chart-line" },
      { label: "仪表盘", to: "/dashboards", icon: "layout-dashboard", isNew: true },
    ],
  },
  {
    label: "集成",
    items: [
      { label: "邮箱", to: "/mail", icon: "mail" },
      { label: "WhatsApp", to: "/whatsapp", icon: "message-circle" },
    ],
  },
  {
    label: "Agent 团队",
    items: [
      { label: "Agent 工作", to: "/agent-work", icon: "workflow" },
      { label: "业务指导", to: "/guidance", icon: "scroll-text" },
    ],
  },
];

export const settingsNav: NavGroup[] = [
  {
    label: "业务配置",
    items: [
      { label: "通用", to: "/settings", icon: "sliders-horizontal" },
      { label: "选项配置", to: "/settings/options", icon: "list-checks", isNew: true },
      { label: "自定义字段", to: "/settings/fields", icon: "braces", isNew: true },
      { label: "校验规则", to: "/settings/validation", icon: "shield-check", isNew: true },
      { label: "唯一字段", to: "/settings/unique", icon: "badge-check", isNew: true },
      { label: "线索接收口", to: "/settings/intake", icon: "webhook", isNew: true },
      { label: "报价单模板", to: "/settings/quote", icon: "receipt", isNew: true },
      { label: "审批流程", to: "/settings/approval-flow", icon: "workflow", when: approvals },
      { label: "演示数据", to: "/settings/demo-data", icon: "package-open" },
    ],
  },
  {
    label: "账号与权限",
    items: [
      { label: "公司信息", to: "/settings/company", icon: "building-2", isNew: true },
      { label: "用户管理", to: "/settings/users", icon: "users" },
      { label: "角色与权限", to: "/settings/roles", icon: "shield-check" },
      { label: "身份认证", to: "/settings/authentication", icon: "shield-check" },
      { label: "API 密钥", to: "/settings/api-keys", icon: "key-round" },
    ],
  },
  {
    label: "流程与自动化",
    items: [
      { label: "工作流", to: "/settings/workflows", icon: "workflow", isNew: true },
      { label: "定时任务", to: "/settings/automation/schedules", icon: "calendar-clock" },
    ],
  },
  {
    label: "通信",
    items: [
      { label: "通知", to: "/settings/notifications", icon: "bell" },
      { label: "邮箱接入", to: "/settings/mail", icon: "mail" },
      { label: "邮件规则", to: "/settings/mail-rules", icon: "list-filter", isNew: true },
      { label: "回收站", to: "/settings/trash", icon: "trash-2", isNew: true },
    ],
  },
  {
    label: "AI",
    items: [
      { label: "Agent", to: "/settings/agents", icon: "bot" },
      { label: "模型服务", to: "/settings/models", icon: "brain-circuit" },
      { label: "技能", to: "/settings/skills", icon: "sparkles" },
      { label: "用量", to: "/settings/usage", icon: "chart-column" },
    ],
  },
  {
    label: "系统",
    items: [
      { label: "文件存储", to: "/settings/file-storage", icon: "hard-drive" },
      { label: "数据库", to: "/settings/database-explorer", icon: "database" },
      { label: "插件", to: "/settings/plugins", icon: "blocks" },
    ],
  },
  {
    label: "平台（平台管理员）",
    items: [{ label: "公司开通", to: "/platform", icon: "building-2", isNew: true, when: (c) => c.isPlatformAdmin }],
  },
];

export function visible(groups: NavGroup[], ctx: NavContext): NavGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.when || i.when(ctx)) })).filter((g) => g.items.length);
}

// 个人设置（原版 38-个人设置）
export const profileNav: NavGroup[] = [
  {
    label: "账号",
    items: [
      { label: "账号与安全", to: "/profile", icon: "lock" },
      { label: "偏好设置", to: "/profile/preferences", icon: "palette" },
      { label: "Agent", to: "/profile/agents", icon: "bot" },
      { label: "通知", to: "/profile/notifications", icon: "bell" },
    ],
  },
  {
    label: "集成",
    items: [
      { label: "API 密钥", to: "/profile/api-keys", icon: "key-round" },
      { label: "邮箱账号", to: "/profile/mail", icon: "mail" },
    ],
  },
];
