// 所有 /v1 路由模块的登记处。新模块在这里加一行。
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppEnv } from "../http/env.ts";
import type { Deps } from "./deps.ts";
import { attachmentRoutes } from "./attachments/routes.ts";
import { authRoutes } from "./auth/routes.ts";
import { customFieldRoutes } from "./custom-fields/routes.ts";
import { dataRuleRoutes } from "./data-rules/routes.ts";
import { geographyRoutes } from "./geography/routes.ts";
import { healthRoutes } from "./health/routes.ts";
import { invitationRoutes } from "./invitations/routes.ts";
import { meRoutes } from "./me/routes.ts";
import { sessionRoutes } from "./me/sessions.ts";
import { memberRoutes } from "./members/routes.ts";
import { optionRoutes } from "./options/routes.ts";
import { platformRoutes } from "./platform/routes.ts";
import { recordRoutes } from "./records/routes.ts";
import { roleRoutes } from "./roles/routes.ts";
import { tenantRoutes } from "./tenant/routes.ts";

export const routeModules: ((app: OpenAPIHono<AppEnv>, deps: Deps) => void)[] = [
  healthRoutes,
  authRoutes,
  meRoutes,
  sessionRoutes,
  tenantRoutes,
  memberRoutes,
  invitationRoutes,
  roleRoutes,
  dataRuleRoutes,
  platformRoutes,
  optionRoutes,
  customFieldRoutes,
  recordRoutes,
  geographyRoutes,
  attachmentRoutes,
];
