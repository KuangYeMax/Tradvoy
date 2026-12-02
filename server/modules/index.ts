// 所有 /v1 路由模块的登记处。新模块在这里加一行。
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppEnv } from "../http/env.ts";
import type { Deps } from "./deps.ts";
import { authRoutes } from "./auth/routes.ts";
import { healthRoutes } from "./health/routes.ts";

export const routeModules: ((app: OpenAPIHono<AppEnv>, deps: Deps) => void)[] = [healthRoutes, authRoutes];
