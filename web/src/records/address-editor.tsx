// 地址编辑按 NocoCRM 的一组草稿提交；省州随国家选择。
import { Popover } from "@base-ui/react/popover";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, boundTenantId } from "../lib/api";
import { useDict } from "../lib/dict";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { OverlayHost, useOverlayHost } from "../ui/overlayHost";
import { Field, Input, Textarea } from "../ui/primitives";
import { fieldOf } from "./config";
import { useRecordMutations, type Row } from "./data";
import { FieldInput, fromApi } from "./editors";
import { AddressPlaceSearch } from "./place-search";
import { useLocked } from "./status";
import { SubdivisionChoice, subdivisionName, useSubdivisions } from "./subdivision";

type AddressObject = "leads" | "companies";
const names = ["country", "state", "city", "address"] as const;
type Key = (typeof names)[number];
type Draft = Record<Key, string>;

function addressOf(row: Row): Draft {
  return { country: fromApi(row.country), state: fromApi(row.state), city: fromApi(row.city), address: fromApi(row.address) };
}

export function AddressRow({ object, row, canEdit }: { object: AddressObject; row: Row; canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const d = useDict();
  const outerHost = useOverlayHost();
  const [popupHost, setPopupHost] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const original = useRef({ id: row.id, tenant: boundTenantId(), address: addressOf(row) });
  const [draft, setDraft] = useState(() => addressOf(row));
  const [error, setError] = useState("");
  const busy = useRef(false);
  const { patch } = useRecordMutations(object);
  const locked = useLocked(object, row);
  const label = d.field("address");
  const lang = i18n.language.startsWith("zh");
  const country = row.country ? d.value(fieldOf(object, "country"), row.country) : "";
  const sub = useSubdivisions(fromApi(row.country));
  const state = country ? subdivisionName(sub.data?.data ?? [], fromApi(row.state), lang) : "";
  const parts = lang ? [country, state, row.city] : [row.city, state, country];
  const region = parts.filter(Boolean).join(lang ? " " : ", ");
  const display = <span className="whitespace-pre-wrap break-words">{[region, row.address].filter(Boolean).join("\n") || "—"}</span>;

  const edit = (key: Key, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value, ...(key === "country" && value !== prev.country && { state: "" }) }));
  };

  async function save() {
    if (busy.current) return;
    const baseline = original.current;
    if (!canEdit || locked || baseline.id !== row.id || baseline.tenant !== boundTenantId()) {
      setOpen(false);
      return;
    }
    const next = { ...draft, state: draft.country ? draft.state : "", city: draft.city.trim(), address: draft.address.trim() };
    // 同一次提交只写编辑过的字段，避免覆盖编辑期间被同事修改的未触碰地址部分。
    const changes = Object.fromEntries(names.filter((key) => next[key] !== baseline.address[key]).map((key) => [key, next[key] || null]));
    if (!Object.keys(changes).length) {
      setOpen(false);
      return;
    }
    busy.current = true;
    setError("");
    try {
      await patch.mutateAsync({ id: baseline.id, patch: changes });
      setOpen(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("records.detail.addressSaveFailed"));
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className={N.d_row}>
      <dt className={N.d_dt}>
        <Icon name="map-pin" className="size-3.5 shrink-0" />
        <span className={N.d_dtText}>{label}</span>
      </dt>
      <dd className={N.d_dd}>
        {canEdit && !locked ? (
          <Popover.Root
            open={open}
            onOpenChange={(next, details) => {
              if (busy.current) return;
              if (next) {
                const address = addressOf(row);
                original.current = { id: row.id, tenant: boundTenantId(), address };
                setDraft(address);
                setError("");
                setOpen(true);
              } else if (details.reason === "escape-key") setOpen(false);
              else void save();
            }}
          >
            <div className="group/location flex min-w-0 items-start gap-1">
              <Popover.Trigger aria-label={label} data-edit-trigger="" className={N.d_editTrigger}>
                {display}
              </Popover.Trigger>
              <Popover.Trigger
                aria-label={t("records.detail.editField", { field: label })}
                className="mt-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-hover focus-visible:opacity-100 pointer-coarse:opacity-100 group-focus-within/location:opacity-100 group-hover/location:opacity-100"
              >
                <Icon name="pencil-line" className="size-3.5" />
              </Popover.Trigger>
            </div>
            <Popover.Portal container={outerHost}>
              <Popover.Positioner side="left" align="start" sideOffset={8} className="z-50">
                <Popover.Popup aria-label={t("records.detail.editAddress")} className="tv-pop w-80 max-w-[calc(100vw-2rem)]">
                  <div ref={setPopupHost}>
                    {popupHost && (
                      <OverlayHost.Provider value={popupHost}>
                        <fieldset className="grid gap-3 p-3" disabled={patch.isPending}>
                          <AddressPlaceSearch onPick={(place) => setDraft((prev) => ({ ...prev, country: place.country, state: place.state ?? "" }))} />
                          <Field label={d.field("country", object)}>
                            <FieldInput
                              field={fieldOf(object, "country")}
                              label={d.field("country", object)}
                              value={draft.country}
                              onChange={(v) => edit("country", v)}
                            />
                          </Field>
                          <Field label={d.field("state", object)}>
                            <SubdivisionChoice
                              label={d.field("state", object)}
                              country={draft.country}
                              value={draft.state}
                              onChange={(value) => edit("state", value)}
                            />
                          </Field>
                          <Field label={d.field("city", object)}>
                            <Input
                              aria-label={d.field("city", object)}
                              value={draft.city}
                              maxLength={500}
                              onChange={(e) => edit("city", e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  void save();
                                }
                              }}
                            />
                          </Field>
                          <Field label={label}>
                            <Textarea
                              aria-label={label}
                              value={draft.address}
                              maxLength={500}
                              rows={2}
                              onChange={(e) => edit("address", e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
                                  e.preventDefault();
                                  void save();
                                }
                              }}
                            />
                          </Field>
                          {error ? (
                            <p role="alert" className="text-sm text-destructive">
                              {error}
                            </p>
                          ) : null}
                        </fieldset>
                      </OverlayHost.Provider>
                    )}
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          display
        )}
      </dd>
    </div>
  );
}
