import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import { subdivisions } from "./isodata.ts";

const list = defineRoute({
  method: "get",
  path: "/v1/geography/subdivisions",
  tags: ["地区资料"],
  summary: "按国家查看省州，保留对标使用的编号",
  request: { query: z.object({ country: z.string().regex(/^[A-Z]{2}$/) }) },
  responses: { 200: json(z.object({ data: z.array(z.object({ code: z.string(), name: z.string(), zhName: z.string().optional() })) })) },
});

export function geographyRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(list, (c) => {
    requireTenant(c);
    return c.json({ data: subdivisions(c.req.valid("query").country) }, 200);
  });
}
