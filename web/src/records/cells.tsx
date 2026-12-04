// 字段值的显示：选项用原版徽标，负责人显示姓名，关联记录可点进去，时间按公司时区显示成「2026-11-30 10:00」。
import { Link } from "react-router";
import type { FieldDef } from "../../../shared/objects";
import { badgeVariant } from "../lib/badge";
import { useDict } from "../lib/dict";
import { useMe } from "../lib/session";
import { Badge } from "../ui/primitives";
import { fieldOf, ui, type RecordObject } from "./config";
import type { Labels, Row } from "./data";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
export function fmtDateTime(iso: unknown, timeZone = "Asia/Shanghai", withTime = true): string {
  if (!iso) return "";
  const key = `${timeZone}|${withTime}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
    });
    fmtCache.set(key, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(String(iso))).map((x) => [x.type, x.value]));
  return withTime ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : `${p.year}-${p.month}-${p.day}`;
}

export function useTimeZone() {
  return useMe().data?.tenant?.timeZone ?? "Asia/Shanghai";
}

const money = (v: unknown, currency?: unknown) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  try {
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency: String(currency || "USD"), maximumFractionDigits: 0 }).format(n);
  } catch {
    return n.toLocaleString();
  }
};

export function FieldValue({ field, row, labels }: { field: FieldDef; row: Row; labels?: Labels }) {
  const d = useDict();
  const tz = useTimeZone();
  const tenantCurrency = useMe().data?.tenant?.currency;
  const v = row[field.key];
  if (v === null || v === undefined || v === "") return null;
  switch (field.type) {
    case "option": {
      const o = d.option(v);
      return <Badge variant={badgeVariant(o)}>{d.optionLabel(o) || labels?.options[String(v)]}</Badge>;
    }
    case "user":
      return <>{labels?.users[String(v)] ?? ""}</>;
    case "relation":
      return field.relation ? (
        <Link to={`/${field.relation}/${String(v)}`} className="underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>
          {labels?.records[String(v)] ?? "…"}
        </Link>
      ) : null;
    case "datetime":
      return <span className="tabular-nums">{fmtDateTime(v, tz)}</span>;
    case "date":
      return <span className="tabular-nums">{String(v).slice(0, 10)}</span>;
    case "number":
      return (
        <span className="tabular-nums">{field.key === "amount" || field.key === "annualRevenue" ? money(v, row.currency ?? tenantCurrency) : String(v)}</span>
      );
    case "url":
      return (
        <a
          href={/^https?:/.test(String(v)) ? String(v) : `https://${String(v)}`}
          target="_blank"
          rel="noreferrer"
          className="underline-offset-4 hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {String(v).replace(/^https?:\/\//, "")}
        </a>
      );
    case "email":
      return (
        <a href={`mailto:${String(v)}`} className="underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>
          {String(v)}
        </a>
      );
    default:
      return <>{d.value(field, v)}</>;
  }
}

/** 列表、看板里的名称：线索是「姓名 / 公司」，商机是「公司 / 商机名」（原版）。 */
export const recordTitle = (object: RecordObject, r: Pick<Row, "name"> & Record<string, unknown>, labels?: Labels) => {
  if (object === "opportunities") {
    const company = labels?.records[String(r.companyId)];
    return company ? `${company} / ${r.name}` : r.name;
  }
  // 只有文本副标题（线索的公司名）拼进名称；联系人的所属公司在单独一列。
  const sub = ui[object].subtitle;
  return sub && fieldOf(object, sub).type === "text" && r[sub] ? `${r.name} / ${String(r[sub])}` : r.name;
};

export { money };
