// 详情页右侧卡片（原版 07 快照）：每行「图标 + 字段名 | 值」，点值就地修改，空值显示「填写 xx」「选择 xx」。
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FieldDef } from "../../../shared/objects";
import { api, ApiError } from "../lib/api";
import { useConfirm } from "../ui/confirm";
import { useDict } from "../lib/dict";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { FieldValue } from "./cells";
import { fieldOf, type RecordObject } from "./config";
import { useRecordMutations, type Labels, type Row } from "./data";
import { FieldInput, fromApi, toApi } from "./editors";
import { statusFieldOf, useLocked, useStatusChange } from "./status";

const ICONS: Record<string, string> = {
  ownerId: "user-round",
  statusId: "circle-dot",
  stageId: "circle-dot",
  source: "signpost",
  createdAt: "calendar-plus",
  updatedAt: "calendar-clock",
  name: "id-card",
  gender: "venus-and-mars",
  jobTitle: "briefcase",
  phone: "phone",
  email: "mail",
  linkedin: "link",
  company: "building-2",
  companyId: "building-2",
  website: "globe",
  industry: "factory",
  employees: "users",
  annualRevenue: "circle-dollar-sign",
  amount: "circle-dollar-sign",
  currency: "coins",
  country: "map-pin",
  state: "map-pin",
  city: "map-pin",
  address: "map-pin",
  type: "tag",
  businessType: "tag",
  expectedCloseAt: "calendar-check",
  resumeAt: "calendar",
  companyDescription: "align-left",
  invalidReasonId: "circle-x",
  churnReasonId: "circle-x",
  lostReasonId: "circle-x",
  pauseReasonId: "circle-pause",
  primary: "star",
  employed: "badge-check",
};

/** 「填写官网」「填写 LinkedIn」：中文字段名不加空格，英文字段名前加一个（原版）。 */
const placeholder = (t: TFunction, pick: boolean, label: string) =>
  t(pick ? "records.detail.pick" : "records.detail.fill", { field: /^[A-Za-z]/.test(label) ? ` ${label}` : label }).replace(/\s+/g, " ");
const isPick = (f: FieldDef) => ["option", "select", "user", "boolean", "country", "relation"].includes(f.type);

type Request = ReturnType<typeof useStatusChange>["request"];

function Editor({ object, row, field, onDone, request }: { object: RecordObject; row: Row; field: FieldDef; onDone: () => void; request: Request }) {
  const d = useDict();
  const { t } = useTranslation();
  const confirm = useConfirm();
  const toast = useToast();
  const { patch } = useRecordMutations(object);
  const [v, setV] = useState(fromApi(row[field.key]));
  const commit = async (next = v) => {
    onDone();
    if (next === fromApi(row[field.key])) return;
    // 改状态 / 阶段：要原因的先弹框（取消就不改）
    const body = field.key === statusFieldOf(object) ? await request(next) : { [field.key]: toApi(field, next) };
    if (!body) return;
    try {
      if (object === "opportunities" && field.key === "companyId") {
        const impact = await api.get<{ names: string[]; truncated: boolean }>(`/v1/records/opportunities/${row.id}/company-change`);
        const prompt = [
          t("records.detail.moveCompanyHint"),
          ...(impact.names.length ? [impact.names.join(t("records.detail.contactSeparator"))] : []),
          ...(impact.truncated ? [t("records.detail.moreImpactedContacts")] : []),
        ].join("\n");
        if (
          !(await confirm({
            title: t("records.detail.moveCompany"),
            body: <span className="whitespace-pre-line">{prompt}</span>,
            confirmText: t("common.confirm"),
          }))
        )
          return;
      }
      await patch.mutateAsync({ id: row.id, patch: body });
    } catch (e) {
      const hint = e instanceof ApiError ? e.details.find((detail) => detail.path === field.key)?.message : undefined;
      toast(hint ?? (e instanceof Error ? e.message : String(e)), "error");
    }
  };
  return (
    <div className="px-1 py-0.5" onKeyDown={(e) => e.key === "Escape" && onDone()}>
      <FieldInput field={field} label={d.field(field.key, object)} value={v} onChange={setV} autoFocus onCommit={commit} />
    </div>
  );
}

function PrimaryToggle({ row, label }: { row: Row; label: string }) {
  const { patch } = useRecordMutations("contacts");
  const toast = useToast();
  const on = row.primary === true;
  return (
    <button
      type="button"
      className="inline-flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted"
      aria-label={label}
      aria-pressed={on}
      disabled={patch.isPending}
      onClick={() =>
        patch.mutate({ id: row.id, patch: { primary: !on } }, { onError: (error) => toast(error instanceof Error ? error.message : String(error), "error") })
      }
    >
      <Icon name="star" className={on ? "size-4 fill-current" : "size-4"} />
      {label}
    </button>
  );
}

export function FieldRow({ object, row, labels, k, canEdit }: { object: RecordObject; row: Row; labels?: Labels; k: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const d = useDict();
  const field = fieldOf(object, k);
  const [editing, setEditing] = useState(false);
  const status = useStatusChange(object);
  const locked = useLocked(object, row);
  const label = d.field(k, object);
  const empty = row[k] === null || row[k] === undefined || row[k] === "";
  const readOnly = field.readOnly || !canEdit || locked;
  // 原因类字段只在有值时出现（状态改成无效 / 流失 / 输单 / 暂停时由流程填写）。
  if (empty && /ReasonId$|^resumeAt$/.test(k)) return null;
  return (
    <div className={N.d_row}>
      <dt className={N.d_dt}>
        <Icon name={ICONS[k] ?? "dot"} className="size-3.5 shrink-0" />
        <span className={N.d_dtText}>{label}</span>
      </dt>
      <dd className={N.d_dd}>
        <div className={N.d_ddRow}>
          {readOnly ? (
            <div className={N.d_readonly}>
              {empty ? <span className="text-muted-foreground">{t("common.none")}</span> : <FieldValue field={field} row={row} labels={labels} />}
            </div>
          ) : object === "contacts" && k === "primary" ? (
            <PrimaryToggle row={row} label={label} />
          ) : editing ? (
            <Editor object={object} row={row} field={field} onDone={() => setEditing(false)} request={status.request} />
          ) : (
            <div
              role="button"
              tabIndex={0}
              aria-label={label}
              data-edit-trigger=""
              className={N.d_editTrigger}
              onClick={() => setEditing(true)}
              onKeyDown={(e) => e.key === "Enter" && setEditing(true)}
            >
              {empty ? (
                <span data-placeholder="true" className="text-muted-foreground">
                  {placeholder(t, isPick(field), label)}
                </span>
              ) : field.type === "textarea" ? (
                <span className="whitespace-pre-wrap break-words">{String(row[k])}</span>
              ) : (
                <FieldValue field={field} row={row} labels={labels} />
              )}
            </div>
          )}
        </div>
        {status.node}
      </dd>
    </div>
  );
}

export function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className={N.d_card}>
      <h3 className={N.d_cardH}>
        <button type="button" aria-expanded={open} className={N.d_cardFold} onClick={() => setOpen(!open)}>
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <Icon name="chevron-down" className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} />
        </button>
      </h3>
      {open && <dl>{children}</dl>}
    </section>
  );
}

const ADDRESS = ["country", "state", "city", "address"] as const;

/** 地址一行显示「国家 省 / 州 城市」+ 详细地址（原版）；点开后分四项修改。 */
export function AddressRow({ object, row, labels, canEdit }: { object: RecordObject; row: Row; labels?: Labels; canEdit: boolean }) {
  const { t } = useTranslation();
  const d = useDict();
  const [open, setOpen] = useState(false);
  const label = d.field("address");
  const head = [row.country ? d.value(fieldOf(object, "country"), row.country) : "", row.state, row.city].filter(Boolean).join(" ");
  const empty = !head && !row.address;
  if (open)
    return (
      <>
        {ADDRESS.map((k) => (
          <FieldRow key={k} object={object} row={row} labels={labels} k={k} canEdit={canEdit} />
        ))}
      </>
    );
  return (
    <div className={N.d_row}>
      <dt className={N.d_dt}>
        <Icon name="map-pin" className="size-3.5 shrink-0" />
        <span className={N.d_dtText}>{label}</span>
      </dt>
      <dd className={N.d_dd}>
        <div className={N.d_ddRow}>
          <div
            role="button"
            tabIndex={0}
            aria-label={label}
            data-edit-trigger=""
            className={N.d_editTrigger}
            onClick={() => canEdit && setOpen(true)}
            onKeyDown={(e) => e.key === "Enter" && canEdit && setOpen(true)}
          >
            {empty ? (
              <span data-placeholder="true" className="text-muted-foreground">
                {placeholder(t, false, label)}
              </span>
            ) : (
              <span className="whitespace-pre-wrap break-words">{[head, row.address].filter(Boolean).join("\n")}</span>
            )}
          </div>
        </div>
      </dd>
    </div>
  );
}
