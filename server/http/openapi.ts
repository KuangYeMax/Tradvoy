// 接口契约工具：所有 /v1 接口用 zod 定义输入输出，由此生成 OpenAPI。统一挂上错误响应。
import { createRoute, z, type RouteConfig } from "@hono/zod-openapi";
import { errorCatalog, type ErrorCode } from "../../shared/errors.ts";

export { z };

const codes = Object.keys(errorCatalog) as [ErrorCode, ...ErrorCode[]];

export const ErrorSchema = z
  .object({
    error: z.object({
      code: z.enum(codes),
      message: z.string(),
      requestId: z.string(),
      details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi("Error");

const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });

export const Ok = z.object({ ok: z.literal(true) }).openapi("Ok");
export const UUID = z.uuid();
export const Paging = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});
export const pageOf = <T extends z.ZodTypeAny>(item: T, name: string) =>
  z.object({ data: z.array(item), meta: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }) }).openapi(name);

export const json = <T extends z.ZodTypeAny>(schema: T, description = "成功") => ({
  description,
  content: { "application/json": { schema } },
});
export const body = <T extends z.ZodTypeAny>(schema: T) => ({ body: { required: true, content: { "application/json": { schema } } } });

type Cfg = Omit<RouteConfig, "responses"> & { responses: RouteConfig["responses"]; public?: boolean };

/** 定义一个 /v1 接口：自动加上标准错误响应和鉴权声明。 */
export function defineRoute<R extends Cfg>(cfg: R) {
  const { public: isPublic, ...rest } = cfg;
  return createRoute({
    ...rest,
    security: isPublic ? [] : [{ session: [] }, { apiKey: [] }],
    responses: {
      ...rest.responses,
      400: errorResponse("参数错误（VALIDATION_FAILED 等）"),
      401: errorResponse("未登录（AUTH_REQUIRED）"),
      403: errorResponse("无权限（FORBIDDEN）"),
      404: errorResponse("找不到（NOT_FOUND）"),
      409: errorResponse("冲突（CONFLICT 等）"),
      500: errorResponse("服务器错误（INTERNAL）"),
    },
  } as unknown as R) as R;
}
