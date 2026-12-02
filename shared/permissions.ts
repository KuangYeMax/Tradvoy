// 权限模型（P-05/P-08/P-09）：角色 = 页面 + 每类记录的四种操作及范围 + 四项销售能力。照 NocoCRM resources.ts 的默认值。
export const objectKeys = ["leads", "companies", "contacts", "opportunities", "tasks", "approvals"] as const;
export type ObjectKey = (typeof objectKeys)[number];

export type ViewScope = "all" | "own" | "none";
export type DeleteScope = "all" | "own" | "created" | "none";
export type ObjectPermission = { view: ViewScope; create: boolean; edit: ViewScope; delete: DeleteScope };

export const capabilities = ["assign", "approve", "export", "sendWhatsApp"] as const;
export type Capability = (typeof capabilities)[number];

export type RolePermissions = {
  admin?: boolean;
  pages?: string[];
  objects?: Partial<Record<ObjectKey, ObjectPermission>>;
  capabilities?: Capability[];
};

const NONE: ObjectPermission = { view: "none", create: false, edit: "none", delete: "none" };
const ALL: ObjectPermission = { view: "all", create: true, edit: "all", delete: "all" };

export function objectPermission(p: RolePermissions, object: ObjectKey): ObjectPermission {
  if (p.admin) return ALL;
  return p.objects?.[object] ?? NONE;
}

export function hasCapability(p: RolePermissions, cap: Capability): boolean {
  return Boolean(p.admin || p.capabilities?.includes(cap));
}

export function canOpenPage(p: RolePermissions, page: string): boolean {
  return Boolean(p.admin || p.pages?.includes("*") || p.pages?.includes(page));
}

export const builtinRoleKeys = ["admin", "sales-manager", "sales-representative"] as const;
