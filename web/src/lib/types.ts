// 前端用的接口类型：直接从服务端 zod schema 推导（只导入类型，不打包服务端代码），接口改了这里跟着变。
import type { z } from "zod";
import type { Me as MeT } from "../../../server/modules/auth/me.ts";
import type { Invitation as InvitationS, InvitationPeek as InvitationPeekS } from "../../../server/modules/invitations/routes.ts";
import type { ApiKey as ApiKeyS } from "../../../server/modules/me/routes.ts";
import type { Option as OptionS } from "../../../server/modules/options/routes.ts";
import type { Session as SessionS } from "../../../server/modules/me/sessions.ts";
import type { Comment as CommentS } from "../../../server/modules/records/more-routes.ts";
import type { Member as MemberS } from "../../../server/modules/members/routes.ts";
import type { Role as RoleS } from "../../../server/modules/roles/routes.ts";
import type { PlatformTenant as PlatformTenantS } from "../../../server/modules/platform/routes.ts";
import type { Tenant as TenantS } from "../../../server/modules/tenant/routes.ts";

export type Me = MeT;
export type Member = z.infer<typeof MemberS>;
export type Invitation = z.infer<typeof InvitationS>;
export type InvitationPeek = z.infer<typeof InvitationPeekS>;
export type Tenant = z.infer<typeof TenantS>;
export type PlatformTenant = z.infer<typeof PlatformTenantS>;
export type Role = z.infer<typeof RoleS>;
export type Page<T> = { data: T[]; meta?: { page: number; pageSize: number; total: number } };
export type ApiKey = z.infer<typeof ApiKeyS>;
export type OptionItem = z.infer<typeof OptionS>;
export type Session = z.infer<typeof SessionS>;
export type Comment = z.infer<typeof CommentS>;
