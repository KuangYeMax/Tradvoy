// 自定义字段值的校验（CF-02）：按字段定义的类型检查，键是字段的 key（cf_ 开头，改名不影响）。
import { AppError } from "../../http/errors.ts";
import { z } from "../../http/openapi.ts";

export type FieldDefRow = {
  key: string;
  name: string;
  type: string;
  required: boolean;
  config: Record<string, unknown>;
  disabled_at: Date | null;
  default_value: unknown;
  unique_value?: boolean;
};

const choices = (cfg: Record<string, unknown>) => (cfg.options as { key: string; archived?: boolean }[] | undefined) ?? [];

function schemaFor(def: Pick<FieldDefRow, "type" | "config">): z.ZodTypeAny {
  const cfg = def.config ?? {};
  switch (def.type) {
    case "text":
      return z.string().max(500);
    case "longText":
      return z.string().max(20000);
    case "number":
      return z.number().finite();
    case "currency":
      return z.object({ amount: z.number().finite(), currency: z.string().regex(/^[A-Z]{3}$/) });
    case "date":
      return z.iso.date();
    case "datetime":
      return z.iso.datetime({ offset: true });
    case "boolean":
      return z.boolean();
    case "select":
      return z.string().refine((v) => choices(cfg).some((o) => o.key === v && !o.archived), "不是可选的选项");
    case "multiSelect":
      return z
        .array(z.string())
        .max(50)
        .refine((vs) => vs.every((v) => choices(cfg).some((o) => o.key === v && !o.archived)), "包含不可选的选项");
    case "link":
      return z.object({ url: z.string().max(1000), label: z.string().max(200).optional() });
    case "rating":
      return z.number().int().min(1).max(5);
    case "address":
      return z.object({
        street: z.string().max(300).optional(),
        city: z.string().max(100).optional(),
        state: z.string().max(100).optional(),
        country: z.string().max(2).optional(),
        postcode: z.string().max(20).optional(),
      });
    default:
      return z.never();
  }
}

/** 定义和记录共用值校验；null 表示无默认值。 */
export function validateCustomDefault(def: { type: string; config: Record<string, unknown> }, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  const result = schemaFor(def).safeParse(value);
  if (!result.success) throw new AppError("VALIDATION_FAILED", {}, [{ path: "defaultValue", message: result.error.issues[0]?.message ?? "默认值格式不对" }]);
  return result.data;
}

/** 返回合并后的 custom 对象。停用的字段不能再录入（CF-06），但已有值保留。 */
export function mergeCustom(
  defs: FieldDefRow[],
  current: Record<string, unknown>,
  input: Record<string, unknown> | undefined,
  creating: boolean,
): Record<string, unknown> {
  const out = { ...current };
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const issues: { path: string; message: string }[] = [];
  for (const [k, v] of Object.entries(input ?? {})) {
    const def = byKey.get(k);
    if (!def || def.disabled_at) {
      issues.push({ path: `custom.${k}`, message: "没有这个字段或已停用" });
      continue;
    }
    if (v === null) {
      if (!creating && def.required) issues.push({ path: `custom.${k}`, message: `${def.name}：必填` });
      delete out[k];
      continue;
    }
    const r = schemaFor(def).safeParse(v);
    if (!r.success) issues.push({ path: `custom.${k}`, message: `${def.name}：${r.error.issues[0]?.message ?? "格式不对"}` });
    else if (!creating && def.required && r.data === "") issues.push({ path: `custom.${k}`, message: `${def.name}：必填` });
    else out[k] = r.data;
  }
  if (creating) {
    for (const d of defs) {
      if (d.disabled_at) continue;
      if (out[d.key] === undefined && d.default_value !== null && d.default_value !== undefined) {
        // 老库可能已有不符合定义的默认值，新记录不再把它原样写入。
        const normalized = schemaFor(d).safeParse(d.default_value);
        if (!normalized.success) {
          issues.push({ path: `custom.${d.key}`, message: `${d.name}：默认值无效，请管理员更正` });
          continue;
        }
        out[d.key] = normalized.data;
      }
      if (d.required && (out[d.key] === undefined || out[d.key] === "")) issues.push({ path: `custom.${d.key}`, message: `${d.name}：必填` });
    }
  }
  if (issues.length) throw new AppError("VALIDATION_FAILED", {}, issues);
  return out;
}
