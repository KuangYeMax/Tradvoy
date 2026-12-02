// 组装 Hono 应用：请求编号 → 语言 → 日志 → 鉴权 → /v1 路由；错误只在这里统一捕获。
import { bodyLimit } from "hono/body-limit";
import { uploadGate } from "./http/limits.ts";
import { MAX_UPLOAD_BYTES } from "./modules/attachments/routes.ts";
import { routePath } from "hono/route";
import { randomUUID } from "node:crypto";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { DB } from "./db/schema.ts";
import { authMiddleware } from "./http/auth.ts";
import type { AppEnv } from "./http/env.ts";
import { AppError, errorBody, fromDatabase } from "./http/errors.ts";
import { logger as defaultLogger, type Logger } from "./http/logger.ts";
import { routeModules } from "./modules/index.ts";

export function pickLocale(header: string | undefined): string {
  const first = header?.split(",")[0]?.trim();
  return first || "zh-CN";
}

export function buildApp(db: Kysely<DB>, opts: { logger?: Logger } = {}): OpenAPIHono<AppEnv> {
  const logger = opts.logger ?? defaultLogger;
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
        throw new AppError("VALIDATION_FAILED", {}, details);
      }
    },
  });

  app.use("*", async (c, next) => {
    const requestId = c.req.header("x-request-id")?.slice(0, 64) || randomUUID();
    c.set("requestId", requestId);
    c.set("locale", pickLocale(c.req.header("accept-language")));
    c.set("log", logger.child({ requestId }));
    const started = performance.now();
    await next();
    c.header("x-request-id", requestId);
    if (c.req.path.startsWith("/v1/")) {
      // 只记路由模板（如 /v1/records/:object/:id），不记原始路径：路径里可能有令牌等敏感值（§2.4.3）。
      const tpl = routePath(c, -1);
      const route = tpl.endsWith("*") ? "(未匹配)" : tpl;
      c.var.log.info({ method: c.req.method, route, status: c.res.status, ms: Math.round(performance.now() - started) }, "request");
    }
  });
  // 请求体上限在解析之前生效（看 Content-Length，也边读边数）：普通接口 1MB，上传 20MB + 表单开销。
  const jsonLimit = bodyLimit({
    maxSize: 1024 * 1024,
    onError: () => {
      throw new AppError("PAYLOAD_TOO_LARGE", { max: "1MB" });
    },
  });
  const uploadLimit = bodyLimit({
    maxSize: MAX_UPLOAD_BYTES + 64 * 1024,
    onError: () => {
      throw new AppError("FILE_TOO_LARGE", { max: "20MB" });
    },
  });
  app.use("/v1/*", (c, next) => (c.req.method === "POST" && c.req.path === "/v1/attachments" ? uploadLimit : jsonLimit)(c, next));
  app.use("/v1/*", authMiddleware(db));
  app.post("/v1/attachments", (_c, next) => uploadGate.run(next));

  app.onError((e, c) => {
    const err = e instanceof AppError ? e : fromDatabase(e);
    if (err instanceof AppError) return c.json(errorBody(err, c.var.locale, c.var.requestId), err.status as 400);
    c.var.log.error({ err: { message: (e as Error).message, stack: (e as Error).stack } }, "未处理的错误");
    return c.json(errorBody(new AppError("INTERNAL"), c.var.locale, c.var.requestId), 500);
  });

  for (const register of routeModules) register(app, { db });
  app.notFound((c) => c.json(errorBody(new AppError("NOT_FOUND"), c.var.locale, c.var.requestId), 404));

  app.openAPIRegistry.registerComponent("securitySchemes", "session", { type: "apiKey", in: "cookie", name: "tv_session" });
  app.openAPIRegistry.registerComponent("securitySchemes", "apiKey", { type: "http", scheme: "bearer", description: "个人 API 密钥（tvk_ 开头）" });
  app.doc31("/v1/openapi.json", { openapi: "3.1.0", info: { title: "Tradvoy API", version: "v1" } });
  return app;
}
