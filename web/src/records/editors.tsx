// 按字段类型给出输入控件：新建表单和详情页行内编辑共用。下拉一律用原版样式的 Select。
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FieldDef } from "../../../shared/objects";
import { api } from "../lib/api";
import { countryCodes } from "../lib/countries";
import { countryName, useDict } from "../lib/dict";
import { Input, Textarea } from "../ui/primitives";
import { Select } from "../ui/select";
import { useMemberOptions, type Row } from "./data";

/** 关联记录的候选：服务端按名称搜索（不只在前几页里找），每次取按名称排序的前 50 条。 */
function useRelationChoices(object: string | undefined, q = "") {
  return useQuery({
    queryKey: ["records", object, "choices", q],
    enabled: !!object,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: () => api.get<{ data: Row[] }>(`/v1/records/${object}?pageSize=50&sort=name${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  });
}

/** 关联字段的下拉：边输边搜；当前值不在这页候选里时单独取它的名字。 */
function RelationSelect({ field, label, value, onPick }: { field: FieldDef; label: string; value: string; onPick: (v: string) => void }) {
  const d = useDict();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(h);
  }, [q]);
  const choices = useRelationChoices(field.relation, debounced).data?.data ?? [];
  const inPage = !value || choices.some((r) => r.id === value);
  const current = useQuery({
    queryKey: ["records", field.relation, "one", value],
    enabled: !inPage,
    queryFn: () => api.get<{ data: Row }>(`/v1/records/${field.relation}/${value}`),
  });
  return (
    <Select
      aria-label={label}
      value={value || null}
      options={choices.map((r) => [r.id, r.name] as [string, string])}
      valueLabel={current.data?.data.name}
      placeholder={d.t("common.none")}
      onSearch={setQ}
      onValueChange={onPick}
    />
  );
}

export function useFieldChoices(field: FieldDef): [string, string][] | undefined {
  const d = useDict();
  const { i18n } = useTranslation();
  const members = useMemberOptions().data?.data;
  const rel = useRelationChoices(field.type === "relation" ? field.relation : undefined).data?.data;
  switch (field.type) {
    case "option":
      // 「已转化」只能通过转化完成，编辑时不给选（L-09）
      return d
        .optionsOf(field.optionSet!)
        .filter((o) => o.kind !== "converted")
        .map((o) => [o.id, d.optionLabel(o)]);
    case "select":
      return (field.values ?? []).map((v) => [v, d.value(field, v)]);
    case "user":
      return (members ?? []).filter((m) => m.status === "active").map((m) => [m.id, m.name]);
    case "boolean":
      return [
        ["true", d.t("values.boolean.true")],
        ["false", d.t("values.boolean.false")],
      ];
    case "country":
      return countryCodes.map((c) => [c, countryName(c, i18n.language)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1], i18n.language));
    case "relation":
      return (rel ?? []).map((r) => [r.id, r.name]);
    default:
      return undefined;
  }
}

/** 表单值 → 接口值：空串变 null，数字转成数，布尔转成 true / false。 */
export function toApi(field: FieldDef, v: string): unknown {
  if (v === "") return null;
  if (field.type === "number") return Number(v);
  if (field.type === "boolean") return v === "true";
  return v;
}
export const fromApi = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

export function FieldInput({
  field,
  label: given,
  value,
  onChange,
  autoFocus,
  onCommit,
}: {
  field: FieldDef;
  label?: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  onCommit?: (v?: string) => void;
}) {
  const d = useDict();
  const choices = useFieldChoices(field);
  const label = given ?? d.field(field.key);
  if (field.type === "relation")
    return (
      <RelationSelect
        field={field}
        label={label}
        value={value}
        onPick={(v) => {
          onChange(v);
          onCommit?.(v);
        }}
      />
    );
  if (choices) {
    return (
      <Select
        aria-label={label}
        value={value || null}
        options={choices}
        placeholder={d.t("common.none")}
        onValueChange={(v) => {
          onChange(v);
          onCommit?.(v);
        }}
      />
    );
  }
  const common = {
    "aria-label": label,
    autoFocus,
    value,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onBlur: () => onCommit?.(),
  };
  if (field.type === "textarea") return <Textarea rows={4} {...common} />;
  const type = field.key === "phone" ? "tel" : field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "email" ? "email" : "text";
  return <Input type={type} min={field.nonnegative ? 0 : undefined} {...common} onKeyDown={(e) => e.key === "Enter" && onCommit?.()} />;
}
