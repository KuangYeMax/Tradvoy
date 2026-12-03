// 错误码表：唯一来源。接口返回 { error: { code, message, requestId, details? } }；docs/error-codes.md 由它生成（pnpm gen:contract）。
// message 按请求语言给出：先中文、英文；其余 10 种语言在 M5 补齐前回落到英文。

export const errorCatalog = {
  VALIDATION_FAILED: {
    status: 400,
    zh: "填写的内容有误，请按提示修改",
    en: "Some fields are invalid",
    when: "请求参数不符合接口 schema；details 里逐项列出字段和原因",
  },
  AUTH_REQUIRED: { status: 401, zh: "请先登录", en: "Please sign in", when: "没有登录凭证，或会话已过期 / 被撤销" },
  AUTH_INVALID_CREDENTIALS: {
    status: 401,
    zh: "用户名或密码不正确",
    en: "Incorrect username or password",
    when: "登录时账号不存在或密码不对（两种情况同一提示，防止探测账号）",
  },
  AUTH_NO_ACTIVE_COMPANY: {
    status: 403,
    zh: "你的账号已被停用，或所在公司已停用，请联系管理员",
    en: "Your account or company is disabled; contact your administrator",
    when: "账号在所有公司都被禁用，或公司被平台停用",
  },
  AUTH_WRONG_PASSWORD: { status: 400, zh: "当前密码不正确", en: "The current password is incorrect", when: "改密码时旧密码不对" },
  PASSWORD_TOO_WEAK: {
    status: 400,
    zh: "密码不符合本公司的密码规则：{{rule}}",
    en: "The password does not meet the policy: {{rule}}",
    when: "新密码不满足公司密码规则（A-06）",
  },
  FORBIDDEN: { status: 403, zh: "你没有权限做这个操作", en: "You don't have permission to do this", when: "已登录但角色权限不允许" },
  NOT_FOUND: {
    status: 404,
    zh: "找不到这条记录，可能已被删除或你没有权限查看",
    en: "Not found, or you don't have access",
    when: "记录不存在、属于别家公司，或不在你的可见范围（三者同一提示）",
  },
  RECORD_DELETE_BLOCKED: {
    status: 409,
    zh: "不能删除：{{reason}}",
    en: "Cannot delete: {{reason}}",
    when: "删除规则不允许（如已转化线索、有审批的商机、公司下还有联系人 / 商机）",
  },
  RECORD_READONLY: {
    status: 409,
    zh: "这条记录只读：{{reason}}",
    en: "This record is read-only: {{reason}}",
    when: "已转化的线索等只读记录被修改",
  },
  CONFLICT: { status: 409, zh: "已有相同的{{field}}，请换一个", en: "{{field}} already exists", when: "违反唯一约束" },
  REFERENCE_INVALID: {
    status: 400,
    zh: "关联的{{fieldZh}}不存在或不可用，请重新选择。",
    en: "The referenced {{field}} does not exist or is unavailable. Select another record.",
    when: "外键指向不存在或别家公司的记录",
  },
  STILL_REFERENCED: {
    status: 409,
    zh: "还有记录在用它，不能删除；可以先停用",
    en: "Still in use; disable it instead",
    when: "删除被其他记录引用的对象（如还挂着负责人的成员）",
  },
  LAST_ADMIN: {
    status: 409,
    zh: "公司至少要保留一位启用的管理员",
    en: "The company must keep at least one active administrator",
    when: "停用 / 删除 / 降级最后一位管理员（P-04）",
  },
  CANNOT_REMOVE_SELF: { status: 409, zh: "不能删除或停用你自己", en: "You can't remove or disable yourself", when: "管理员对自己执行删除 / 停用（P-04）" },
  EMAIL_TAKEN: {
    status: 409,
    zh: "这个邮箱已有账号，请改用「邀请用户」让对方加入",
    en: "This email already has an account; invite them instead",
    when: "管理员直接新建成员时邮箱已存在",
  },
  USERNAME_TAKEN: { status: 409, zh: "这个用户名已被使用", en: "This username is taken", when: "用户名重复" },
  ALREADY_MEMBER: { status: 409, zh: "对方已经是本公司成员", en: "Already a member of this company", when: "邀请已在本公司的邮箱" },
  INVITATION_INVALID: {
    status: 410,
    zh: "邀请链接已失效（已使用、已撤销或超过 7 天），请联系管理员重新邀请",
    en: "This invitation is no longer valid",
    when: "邀请令牌不存在、已接受、已撤销或过期",
  },
  INVITATION_NEEDS_PROFILE: { status: 400, zh: "请填写姓名并设置密码", en: "Enter your name and a password", when: "新账号接受邀请时缺少姓名或密码" },
  INVITATION_LOGIN_FIRST: {
    status: 409,
    zh: "这个邮箱已有账号，请先登录该账号再接受邀请",
    en: "Sign in to this account first, then accept",
    when: "邀请的邮箱已有账号但当前未以该账号登录",
  },
  MEMBER_IN_OTHER_COMPANY: {
    status: 409,
    zh: "此人还属于其他公司，不能替他重置密码；请让本人在登录页用「忘记密码」",
    en: "This person also belongs to another company; ask them to reset it themselves",
    when: "管理员重置的成员同时属于别家公司",
  },
  SAVED_VIEW_STATE_CONFLICT: {
    status: 409,
    zh: "视图配置已在别处更新，请先另存当前修改，或放弃修改后重新读取。",
    en: "This view changed elsewhere. Save a copy or discard your changes and reload the view.",
    when: "覆盖已保存视图时提交的配置版本不是当前版本",
  },
  SAVED_VIEW_STATE_RESTRICTED: {
    status: 400,
    zh: "配置中有暂不支持的字段或条件，请移除后再保存。",
    en: "Remove unsupported fields or filters from the view before saving.",
    when: "覆盖已保存视图时提交了无法完整应用的配置",
  },
  RULE_VERSION_CONFLICT: {
    status: 409,
    zh: "这条规则已被别人修改，请重新加载后再核对",
    en: "This rule was changed by someone else; reload and review it",
    when: "保存数据规则时版本号不是最新（P-10）",
  },
  BUILTIN_PROTECTED: { status: 409, zh: "内置项不能删除，只能改名或调整", en: "Built-in items can't be deleted", when: "删除内置角色 / 选项 / 字段" },
  FIELD_LIMIT_REACHED: {
    status: 409,
    zh: "每个对象最多 {{limit}} 个自定义字段",
    en: "At most {{limit}} custom fields per object",
    when: "自定义字段超过上限（CF-09）",
  },
  FIELD_NOT_DISABLED: {
    status: 409,
    zh: "请先停用这个字段，再彻底删除",
    en: "Disable the field before deleting it",
    when: "彻底删除未停用的自定义字段（CF-06）",
  },
  TENANT_UNBOUND: {
    status: 409,
    zh: "页面没有绑定公司，请刷新后再试",
    en: "This page is not bound to a company, please reload",
    when: "网页会话调公司业务接口没带 X-Tenant-Id",
  },
  TENANT_MISMATCH: {
    status: 409,
    zh: "当前公司已在其他标签页切换，请刷新页面",
    en: "The company was switched in another tab; please reload",
    when: "请求头 X-Tenant-Id（界面所示公司）和会话当前公司不一致",
  },
  FILE_TOO_LARGE: { status: 413, zh: "文件太大，最大 {{max}}", en: "File too large (max {{max}})", when: "上传超过大小限制" },
  UPLOAD_TIMEOUT: { status: 408, zh: "上传超时，请重试", en: "Upload timed out, please retry", when: "整个上传超过时限（5 分钟）仍未收完" },
  PAYLOAD_TOO_LARGE: { status: 413, zh: "提交的内容太大，最大 {{max}}", en: "Request body too large (max {{max}})", when: "请求体超过上限（普通接口 1MB）" },
  FILE_TYPE_NOT_ALLOWED: { status: 415, zh: "不支持这种文件类型", en: "File type not allowed", when: "上传了不允许的类型（如 Logo 不是图片）" },
  MAIL_NOT_CONFIGURED: {
    status: 503,
    zh: "系统还没配置发信邮箱，请联系管理员重置密码",
    en: "System mail is not configured; ask an administrator to reset your password",
    when: "忘记密码时系统发信未配置（A-02，照对方）",
  },
  RATE_LIMITED: { status: 429, zh: "操作太频繁，请稍后再试", en: "Too many attempts; try again later", when: "登录等接口超过频率限制" },
  INTERNAL: {
    status: 500,
    zh: "服务器出错了，请稍后重试；问题持续请把请求编号发给管理员",
    en: "Server error; try again later",
    when: "未预期的错误（日志里有请求编号可查）",
  },
} as const satisfies Record<string, { status: number; zh: string; en: string; when: string }>;

export type ErrorCode = keyof typeof errorCatalog;

export type ErrorBody = {
  error: { code: ErrorCode; message: string; requestId: string; details?: { path: string; message: string }[] };
};

export function errorMessage(code: ErrorCode, locale: string, params: Record<string, string> = {}): string {
  const entry = errorCatalog[code];
  const template = locale.startsWith("zh") ? entry.zh : entry.en;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => params[k] ?? (k === "fieldZh" ? params.field : "") ?? "");
}
