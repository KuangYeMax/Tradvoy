import type { OpenAPIHono } from "@hono/zod-openapi";
import { inTenant } from "../../db/tx.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv } from "../../http/env.ts";
import { body, defineRoute, json, z } from "../../http/openapi.ts";
import type { Deps } from "../deps.ts";
import { leadConversionPreview } from "./lead-conversion-preview.ts";
import { convertLead, LeadConversionInput } from "./lead-conversion.ts";
import { IdParam } from "./query.ts";

const convert = defineRoute({
  method: "post",
  path: "/v1/records/leads/{id}/convert",
  tags: ["记录：leads"],
  summary: "一次性转化线索：选建公司和联系人、可选新商机、重挂任务，失败全部回滚",
  request: { params: IdParam, ...body(LeadConversionInput) },
  responses: {
    200: json(
      z.object({
        data: z.object({
          id: z.uuid(),
          statusId: z.uuid(),
          convertedAt: z.iso.datetime(),
          companyId: z.uuid().nullable(),
          contactId: z.uuid().nullable(),
          opportunityId: z.uuid().nullable(),
        }),
      }),
    ),
  },
});

const suggestion = z.object({ id: z.uuid(), name: z.string() });
const preview = defineRoute({
  method: "get",
  path: "/v1/records/leads/{id}/conversion-preview",
  tags: ["记录：leads"],
  summary: "线索转化时的可见公司和联系人建议（各最多 12 条）",
  request: { params: IdParam },
  responses: { 200: json(z.object({ companies: z.array(suggestion), contacts: z.array(suggestion.extend({ companyId: z.uuid() })) })) },
});

export function registerLeadConversion(app: OpenAPIHono<AppEnv>, db: Deps["db"]): void {
  app.openapi(preview, async (c) => {
    const auth = requireTenant(c);
    const id = c.req.valid("param").id;
    const data = await inTenant(db, auth, (trx) => leadConversionPreview(trx, auth, id), true);
    return c.json(data, 200);
  });
  app.openapi(convert, async (c) => {
    const auth = requireTenant(c);
    const id = c.req.valid("param").id;
    const input = c.req.valid("json");
    const data = await inTenant(db, auth, (trx) => convertLead(trx, auth, id, input, c.var.requestId));
    return c.json({ data }, 200);
  });
}
