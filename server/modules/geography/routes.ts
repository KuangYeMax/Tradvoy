import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import { searchPlaces } from "./places.ts";
import { subdivisions } from "./isodata.ts";

const list = defineRoute({
  method: "get",
  path: "/v1/geography/subdivisions",
  tags: ["地区资料"],
  summary: "按国家查看省州，保留对标使用的编号",
  request: { query: z.object({ country: z.string().regex(/^[A-Z]{2}$/) }) },
  responses: { 200: json(z.object({ data: z.array(z.object({ code: z.string(), name: z.string(), zhName: z.string().optional() })) })) },
});

const search = defineRoute({
  method: "get",
  path: "/v1/geography/places",
  tags: ["地区资料"],
  summary: "按中英文名称查询国家及省州（最多十项）",
  request: { query: z.object({ q: z.string().trim().min(1).max(100), locale: z.enum(["en", "zh-CN"]).default("zh-CN") }) },
  responses: { 200: json(z.object({ data: z.array(z.object({ country: z.string(), state: z.string().nullable(), label: z.string() })).max(10) })) },
});

export function geographyRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(search, (c) => {
    requireTenant(c);
    const { q, locale } = c.req.valid("query");
    return c.json({ data: searchPlaces(q, locale) }, 200);
  });
  app.openapi(list, (c) => {
    requireTenant(c);
    return c.json({ data: subdivisions(c.req.valid("query").country) }, 200);
  });
}
