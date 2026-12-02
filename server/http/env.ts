// 每个请求在上下文里带的东西：请求编号、语言、日志器，以及登录后的身份。
import type { DataRule } from "../../shared/data-rules.ts";
import type { RolePermissions } from "../../shared/permissions.ts";
import type { Logger } from "./logger.ts";

export type Auth = {
  userId: string;
  tenantId: string | null;
  roleId: string | null;
  roleKey: string | null;
  permissions: RolePermissions;
  isPlatformAdmin: boolean;
  via: "session" | "apiKey";
  sessionHash?: string;
  /** 适用于本人的启用中的数据规则（P-10）；inTenant 开头加载，管理员不加载 */
  rules?: DataRule[];
};

export type AppEnv = {
  Variables: { requestId: string; locale: string; log: Logger; auth: Auth | null };
};
