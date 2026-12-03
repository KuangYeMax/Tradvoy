// 内置角色在库里不存名字（name 为空，界面按 key 翻译）；自建角色用自己的名字。
const builtin: Record<string, string> = { admin: "管理员", "sales-manager": "销售经理", "sales-representative": "销售人员" };

export const roleLabel = (r: { key: string; name: string }) => r.name || builtin[r.key] || r.key;
