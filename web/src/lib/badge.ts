import type { OptionColor } from "../../../shared/option-color.ts";

// 选项 → 徽标样式（纯函数，前后端测试都能直接引用）。
export type Variant = "info" | "success" | "warning" | "destructive" | "ai" | "outline";
/** 原版内置状态的徽标颜色（照原版页面：进行中蓝、成交绿、无效 / 输单 / 流失红、培育 / 暂停橙、潜在客户灰）。 */
const BUILTIN: Record<string, Variant> = {
  "leadStatus.nurturing": "warning",
  "companyStatus.prospect": "outline",
  "companyStatus.inactive": "outline",
};
const BY_KIND: Record<string, Variant> = {
  won: "success",
  converted: "success",
  customer: "success",
  lost: "destructive",
  invalid: "destructive",
  churned: "destructive",
  paused: "warning",
};
const BY_COLOR: Record<string, Variant> = { blue: "info", green: "success", orange: "warning", yellow: "warning", red: "destructive", purple: "ai" };
const CUSTOM: Record<OptionColor, Variant> = { gray: "outline", blue: "info", green: "success", orange: "warning", red: "destructive", purple: "ai" };
/** 未显式设置颜色时保留原版色；颜色始终只影响展示。 */
export function badgeVariant(o?: { set: string; key: string; kind: string; color?: string; colorOverride?: OptionColor; builtin?: boolean }): Variant {
  if (!o) return "outline";
  if (!o.builtin && o.key !== "other" && o.colorOverride) return CUSTOM[o.colorOverride];
  const fixed = BUILTIN[`${o.set}.${o.key}`] ?? BY_KIND[o.kind];
  if (fixed) return fixed;
  if (
    ["leadStatus", "companyStatus", "stage"].includes(o.set) &&
    /^(new|working|qualified|contact|qualification|validation|proposal|negotiation|contract)$/.test(o.key)
  )
    return "info";
  return BY_COLOR[o.color ?? ""] ?? "outline";
}
