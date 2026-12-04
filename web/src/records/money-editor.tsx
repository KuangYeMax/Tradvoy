// 金额和币种作为同一份草稿保存；不把十进制金额转成 JavaScript 浮点数。
import { Popover } from "@base-ui/react/popover";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { boundTenantId } from "../lib/api";
import { useMe } from "../lib/session";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { OverlayHost, useOverlayHost } from "../ui/overlayHost";
import { Field, Input } from "../ui/primitives";
import { FieldValue } from "./cells";
import { fieldOf } from "./config";
import { useRecordMutations, type Row } from "./data";
import { FieldInput, fromApi } from "./editors";
import { useLocked } from "./status";

type Object = "leads" | "companies" | "opportunities";
type Amount = "amount" | "annualRevenue";
type Draft = { amount: string; currency: string };
const clean = (value: string) =>
  value
    .replace(/^\./, "0.")
    .replace(/\.$/, "")
    .replace(/^0+(?=\d)/, "")
    .replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");

export function MoneyRow({ object, row, amountKey, canEdit }: { object: Object; row: Row; amountKey: Amount; canEdit: boolean }) {
  const { t } = useTranslation();
  const me = useMe().data;
  const amountField = fieldOf(object, amountKey);
  const currencyField = fieldOf(object, "currency");
  const outerHost = useOverlayHost();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const { patch } = useRecordMutations(object);
  const locked = useLocked(object, row);
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const start = useRef<{ id: string; tenant: string | null; shown: Draft } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const label = t("fields." + amountKey);
  const open = !!draft && canEdit && !locked;
  const display = <FieldValue field={amountField} row={row} />;

  function begin() {
    const value = { amount: fromApi(row[amountKey]), currency: fromApi(row.currency) };
    const shown = { ...value, currency: value.currency || me?.tenant?.currency || "" };
    start.current = { id: row.id, tenant: boundTenantId(), shown };
    setDraft(shown);
    setError("");
  }

  async function save() {
    const original = start.current;
    if (pending.current || !original || !draft) return;
    if (!open || original.id !== row.id || original.tenant !== boundTenantId()) {
      setDraft(undefined);
      return;
    }
    const raw = draft.amount.trim();
    const amount = clean(raw);
    if (raw !== "" && !(amountField.nonnegative ? /^\d+(\.\d+)?$/ : /^-?\d+(\.\d+)?$/).test(amount)) {
      setError(t("records.detail.invalidAmount"));
      return;
    }
    if (clean(original.shown.amount) === amount && original.shown.currency === draft.currency) {
      setDraft(undefined);
      return;
    }
    // 同一 PATCH 提交双方；沿用对象默认币种与服务端校验。
    pending.current = true;
    setError("");
    try {
      await patch.mutateAsync({ id: original.id, patch: { [amountKey]: amount || null, currency: draft.currency || null } });
      setDraft(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className={N.d_row}>
      <dt className={N.d_dt}>
        <Icon name="circle-dollar-sign" className="size-3.5 shrink-0" />
        <span className={N.d_dtText}>{label}</span>
      </dt>
      <dd className={N.d_dd}>
        {canEdit && !locked ? (
          <Popover.Root
            open={open}
            onOpenChange={(next, details) => {
              if (pending.current) return;
              if (next) begin();
              else if (details.reason === "escape-key") setDraft(undefined);
              else void save();
            }}
          >
            <div className="group/money flex min-w-0 items-start gap-1">
              <Popover.Trigger aria-label={label} data-edit-trigger="" className={N.d_editTrigger}>
                {row[amountKey] == null ? <span className="text-muted-foreground">{t("common.none")}</span> : display}
              </Popover.Trigger>
              <Popover.Trigger
                aria-label={t("records.detail.editField", { field: label })}
                className="mt-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-hover focus-visible:opacity-100 pointer-coarse:opacity-100 group-focus-within/money:opacity-100 group-hover/money:opacity-100"
              >
                <Icon name="pencil-line" className="size-3.5" />
              </Popover.Trigger>
            </div>
            <Popover.Portal container={outerHost}>
              <Popover.Positioner side="left" align="start" sideOffset={8} className="z-50">
                <Popover.Popup
                  aria-label={t("records.detail.editField", { field: label })}
                  initialFocus={input}
                  className="tv-pop w-80 max-w-[calc(100vw-2rem)]"
                >
                  <div ref={setHost}>
                    {draft && (
                      <OverlayHost.Provider value={host ?? outerHost}>
                        <fieldset className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 p-3" disabled={patch.isPending}>
                          <Field label={t("fields.currency")}>
                            <FieldInput
                              field={currencyField}
                              label={t("fields.currency")}
                              value={draft.currency}
                              onChange={(currency) => setDraft((current) => current && { ...current, currency })}
                            />
                          </Field>
                          <Field label={label}>
                            <Input
                              ref={input}
                              aria-label={label}
                              inputMode="decimal"
                              maxLength={32}
                              value={draft.amount}
                              onChange={(e) => {
                                const amount = e.currentTarget.value;
                                setDraft((current) => current && { ...current, amount });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  void save();
                                }
                              }}
                            />
                          </Field>
                          {error && (
                            <p role="alert" className="col-span-2 text-sm text-destructive">
                              {error}
                            </p>
                          )}
                        </fieldset>
                      </OverlayHost.Provider>
                    )}
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <div className={N.d_readonly}>{row[amountKey] == null ? t("common.none") : display}</div>
        )}
      </dd>
    </div>
  );
}
