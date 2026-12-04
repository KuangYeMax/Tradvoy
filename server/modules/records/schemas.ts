// 由字段登记表（shared/objects.ts）生成每类记录的 zod schema：一份定义同时用于校验和 OpenAPI。
import { objects, type FieldDef, type ObjectDef } from "../../../shared/objects.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { z } from "../../http/openapi.ts";

function fieldSchema(f: FieldDef): z.ZodTypeAny {
  switch (f.type) {
    case "number":
      return z
        .union([f.nonnegative ? z.number().nonnegative() : z.number(), z.string().regex(f.nonnegative ? /^\d+(\.\d+)?$/ : /^-?\d+(\.\d+)?$/)])
        .transform(String);
    case "boolean":
      return z.boolean();
    case "date":
      return z.iso.date();
    case "datetime":
      return z.iso.datetime({ offset: true });
    case "email":
      return z.email().max(200);
    case "url":
      return z.url({ protocol: /^https?$/ }).max(500);
    case "select":
      return z.enum(f.values as [string, ...string[]]);
    case "option":
    case "relation":
    case "user":
      return z.uuid();
    case "country":
      return z.string().regex(/^[A-Z]{2}$/);
    case "subdivision":
      return z.string().max(10);
    case "textarea":
      return z.string().max(20000);
    default:
      return z.string().trim().max(500);
  }
}

const nameOf = (o: ObjectKey) => o.charAt(0).toUpperCase() + o.slice(1, -1).replace(/ie$/, "y");

export function inputSchema(def: ObjectDef, mode: "create" | "update") {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of def.fields) {
    const s = fieldSchema(f);
    const defaulted = f.key === "ownerId" || f.type === "option" || f.key === "currency";
    shape[f.key] = mode === "create" && f.required && !defaulted ? s : s.nullable().optional();
  }
  shape.custom = z.record(z.string().regex(/^cf_[a-z0-9]{6,24}$/), z.unknown()).optional();
  return z
    .object(shape)
    .strict()
    .openapi(`${nameOf(def.key)}${mode === "create" ? "Create" : "Update"}`);
}

export function recordSchema(def: ObjectDef) {
  const shape: Record<string, z.ZodTypeAny> = {
    id: z.string(),
    ownerId: z.string(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    custom: z.record(z.string(), z.unknown()),
  };
  for (const f of def.fields) if (!(f.key in shape)) shape[f.key] = z.unknown().nullable();
  if (def.key === "leads") {
    // 转化去向是只读投影，不能出现在 create/update 校验表。
    shape.convertedAt = z.iso.datetime().nullable().optional();
    for (const key of ["convertedCompanyId", "convertedContactId", "convertedOpportunityId"]) shape[key] = z.uuid().nullable().optional();
  }
  return z.object(shape).openapi(nameOf(def.key));
}

export const schemas = Object.fromEntries(
  (Object.keys(objects) as ObjectKey[]).map((k) => [
    k,
    { create: inputSchema(objects[k], "create"), update: inputSchema(objects[k], "update"), record: recordSchema(objects[k]) },
  ]),
) as Record<ObjectKey, { create: z.ZodObject; update: z.ZodObject; record: z.ZodObject }>;
