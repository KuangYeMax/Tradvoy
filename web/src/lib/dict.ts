// 字段名、固定取值、可配置选项的显示名：自建选项用公司自己起的名字，内置的按当前语言翻译。
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { objects, type FieldDef } from "../../../shared/objects";
import type { ObjectKey } from "../../../shared/permissions";
import { api } from "./api";
import type { OptionItem } from "./types";

export const optionDisplayName = (o: Pick<OptionItem, "set" | "key" | "label" | "labels">, language: string, t: TFunction): string =>
  o.labels[language] || o.label || t(`options.${o.set}.${o.key}`, { defaultValue: o.key });

export function useOptions() {
  return useQuery({ queryKey: ["options"], queryFn: () => api.get<{ data: OptionItem[] }>("/v1/options"), staleTime: 60_000 });
}

export function useDict() {
  const { t, i18n } = useTranslation();
  const options = useOptions().data?.data ?? [];
  const byId = new Map(options.map((o) => [o.id, o]));
  const optionLabel = (o: Pick<OptionItem, "set" | "key" | "label" | "labels"> | undefined) => (o ? optionDisplayName(o, i18n.language, t) : "");
  /** 字段名；线索、联系人的 name 叫「姓名」，其余叫「名称」（原版用词）。 */
  const field = (key: string, object?: string) =>
    key === "name" && (object === "leads" || object === "contacts")
      ? t("fields.leadName")
      : (key === "company" && object === "leads") || (key === "companyId" && (object === "contacts" || object === "opportunities"))
        ? t("fields.companyName")
        : t(`fields.${key}`, { defaultValue: key });
  const value = (f: FieldDef, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "";
    if (f.type === "option") return optionLabel(byId.get(String(v)));
    if (f.type === "boolean") return t(`values.boolean.${String(v)}`);
    if (f.type === "select") return t(`values.${f.key}.${String(v)}`, { defaultValue: String(v) });
    if (f.type === "country") return countryName(String(v), i18n.language);
    return String(v);
  };
  const optionsOf = (set: string, includeArchived = false) =>
    options.filter((o) => o.set === set && (includeArchived || !o.archived)).sort((a, b) => a.sort - b.sort);
  return { t, field, value, optionLabel, option: (id: unknown) => byId.get(String(id)), optionsOf, fieldsOf: (o: ObjectKey) => objects[o].fields };
}

const regionNames = new Map<string, Intl.DisplayNames>();
export function countryName(code: string, lng: string): string {
  let n = regionNames.get(lng);
  if (!n) regionNames.set(lng, (n = new Intl.DisplayNames([lng], { type: "region" })));
  try {
    return n.of(code) ?? code;
  } catch {
    return code;
  }
}

/** 选项颜色 → 原版徽标样式（data-variant）。 */
