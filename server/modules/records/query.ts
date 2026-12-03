// 记录列表类接口共用的查询参数。
import { Paging, z } from "../../http/openapi.ts";

const jsonParam = (what: string) =>
  z
    .string()
    .max(4000)
    .optional()
    .transform((s, ctx) => {
      if (!s) return undefined;
      try {
        const v: unknown = JSON.parse(s);
        if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
      } catch {
        /* 落到下面统一报错 */
      }
      ctx.addIssue({ code: "custom", message: `${what}必须是 JSON 对象` });
      return z.NEVER;
    });

export const ListQuery = Paging.extend({
  sort: z.string().max(40).optional().describe("字段名，降序前加 -；默认 -updatedAt"),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe(
      "按名称模糊搜；线索支持名称、公司、邮箱、电话、官网、LinkedIn 多词；联系人支持名称、可见公司、邮箱、电话、LinkedIn 多词（组合至少一词达三字）；商机可用可见公司名（三字及以上）",
    ),
  scope: z.enum(["team", "mine"]).default("team").describe("团队 / 我负责的（R-01）"),
  filter: jsonParam("filter").describe('内置字段条件，JSON：{"statusId":"…","source":["website","ai"]}'),
  custom: jsonParam("custom").describe('自定义字段等值条件，JSON：{"cf_xxx":"值"}'),
});
export const Labels = z.record(z.string(), z.record(z.string(), z.string()));
export const IdParam = z.object({ id: z.uuid() });
