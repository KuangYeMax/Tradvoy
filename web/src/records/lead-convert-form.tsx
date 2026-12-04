import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  companyConversionFields,
  contactConversionFields,
  conversionSuggestionLimit,
  conversionValuePresent,
  leadConversionProposal,
  opportunityConversionFields,
  type LeadConversionAccess,
} from "../../../shared/lead-conversion";
import { api, ApiError } from "../lib/api";
import { useDict } from "../lib/dict";
import { Button, Dialog, Field, Input } from "../ui/primitives";
import { Select } from "../ui/select";
import { fieldOf } from "./config";
import { recordsKey, useList, useRecord, type Row } from "./data";
import { FieldInput, fromApi, toApi } from "./editors";
import { SubdivisionChoice } from "./subdivision";

type Entity = "companies" | "contacts";
type Mode = "new" | "existing";
type Fields = Record<string, unknown>;
type Suggestion = { id: string; name: string; companyId?: string };
type Section = {
  mode: Mode;
  id: string;
  changes: Fields;
  overrides: string[];
};
const initial = (create: boolean): Section => ({ mode: create ? "new" : "existing", id: "", changes: {}, overrides: [] });
const resolveSection = (choice: Section | undefined, create: boolean, suggestions: Suggestion[]): Section =>
  choice ?? (suggestions.length === 1 ? { ...initial(create), mode: "existing", id: suggestions[0].id } : initial(create));

const PAGE_SIZE = 20;
const format = (v: unknown) => fromApi(v) || "—";

function Picker({ object, id, companyId, onPick }: { object: Entity; id: string; companyId?: string; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const label = t(`records.convertFlow.pick.${object}`);
  const [q, setQ] = useState("");
  const [word, setWord] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setWord(q.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const choices = useList(
    object,
    { q: word, page, pageSize: PAGE_SIZE, sort: "name", ...(companyId && { filter: { companyId } }) },
    object === "companies" || !!companyId,
  );
  const records = choices.data?.data ?? [];
  const selected = useRecord(object, id);
  const pages = Math.ceil((choices.data?.meta.total ?? 0) / PAGE_SIZE);
  return (
    <div className="space-y-2">
      <Field label={label}>
        <Input aria-label={t("records.convertFlow.search", { label })} maxLength={100} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <Select
          aria-label={label}
          value={id || null}
          valueLabel={selected.data?.data.name}
          options={records.map((r): [string, string] => [r.id, r.name])}
          placeholder={t("records.convertFlow.choose")}
          onValueChange={onPick}
          disabled={choices.isPending || choices.isError}
        />
      </Field>
      {choices.isError && (
        <p role="alert" className="text-sm text-destructive">
          {choices.error.message}
        </p>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button small variant="outline" onClick={() => setPage(page - 1)} disabled={page === 1}>
            {t("common.prevPage")}
          </Button>
          <span className="text-sm">
            {page} / {pages}
          </span>
          <Button small variant="outline" onClick={() => setPage(page + 1)} disabled={page >= pages}>
            {t("common.nextPage")}
          </Button>
        </div>
      )}
    </div>
  );
}

function EditableFields({
  object,
  keys,
  values,
  change,
}: {
  object: Entity | "opportunities";
  keys: readonly string[];
  values: Fields;
  change: (key: string, value: unknown) => void;
}) {
  const d = useDict();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {keys.map((key) => {
        const field = fieldOf(object, key);
        const label = d.field(key, object);
        return (
          <Field key={key} label={label}>
            {key === "state" ? (
              <SubdivisionChoice country={fromApi(values.country)} value={fromApi(values.state)} label={label} onChange={(v) => change(key, v || null)} />
            ) : (
              <FieldInput
                field={field}
                label={label}
                value={fromApi(values[key])}
                onChange={(v) => change(key, field.type === "number" ? v || null : toApi(field, v))}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}

function RecordSection({
  object,
  keys,
  value,
  proposed,
  create,
  companyId,
  suggestions = [],
  set,
}: {
  object: Entity;
  keys: readonly string[];
  value: Section;
  proposed: Fields;
  create: boolean;
  companyId?: string;
  suggestions?: Suggestion[];
  set: (next: Section) => void;
}) {
  const { t } = useTranslation();
  const dict = useDict();
  const current = useRecord(object, value.mode === "existing" ? value.id : "");
  const row = current.data?.data;
  const conflicts = row
    ? keys.filter((k) => conversionValuePresent(proposed[k]) && conversionValuePresent(row[k]) && format(row[k]) !== format(proposed[k]))
    : [];
  const edit = (key: string, data: unknown) => {
    const countryChanged = key === "country" && data !== (value.changes.country ?? proposed.country);
    set({ ...value, changes: { ...value.changes, [key]: data, ...(countryChanged && { state: null }) } });
  };
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t(`objects.${object}.one`)}</h3>
        <div className="flex gap-2">
          <Button
            small
            variant={value.mode === "new" ? "primary" : "outline"}
            disabled={!create}
            onClick={() => set({ ...value, mode: "new", id: "", overrides: [] })}
          >
            {t(`records.convertFlow.new.${object}`)}
          </Button>
          <Button
            small
            variant={value.mode === "existing" ? "primary" : "outline"}
            disabled={object === "contacts" && !companyId}
            onClick={() => set({ ...value, mode: "existing", overrides: [] })}
          >
            {t(`records.convertFlow.existing.${object}`)}
          </Button>
        </div>
      </div>
      {!!suggestions.length && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t("records.convertFlow.suggestions")}</span>
          {suggestions.map((item) => (
            <Button key={item.id} variant="outline" small onClick={() => set({ ...value, mode: "existing", id: item.id, overrides: [] })}>
              {item.name}
            </Button>
          ))}
        </div>
      )}
      {value.mode === "new" ? (
        <EditableFields object={object} keys={keys} values={{ ...proposed, ...value.changes }} change={edit} />
      ) : object === "contacts" && !companyId ? (
        <p className="text-sm text-muted-foreground">{t("records.convertFlow.companyFirst")}</p>
      ) : (
        <>
          <Picker key={companyId ?? object} object={object} id={value.id} companyId={companyId} onPick={(id) => set({ ...value, id, overrides: [] })} />
          {value.id && current.isError && (
            <p role="alert" className="text-sm text-destructive">
              {current.error.message}
            </p>
          )}
          {row && <p className="text-sm text-muted-foreground">{t("records.convertFlow.keepExisting")}</p>}
          {conflicts.map((key) => {
            const checked = value.overrides.includes(key);
            const field = fieldOf(object, key);
            const display = (v: unknown) => dict.value(field, v);
            return (
              <label key={key} className="flex items-start gap-2 break-all text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => set({ ...value, overrides: e.target.checked ? [...value.overrides, key] : value.overrides.filter((k) => k !== key) })}
                />
                <span>
                  {dict.field(key, object)}：{display(row?.[key])} → {display(proposed[key])}
                </span>
              </label>
            );
          })}
        </>
      )}
    </section>
  );
}

export function LeadConvertForm({ lead, access, onClose }: { lead: Row; access: LeadConversionAccess; onClose: () => void }) {
  const { t } = useTranslation();
  const dict = useDict();
  const qc = useQueryClient();
  const [companyChoice, setCompany] = useState<Section>();
  const [contactChoice, setContact] = useState<Section>();
  const [deal, setDeal] = useState<Fields>({});
  const [withDeal, setWithDeal] = useState(false);
  const [busy, setBusy] = useState(false);
  const latch = useRef(false);
  const [error, setError] = useState<string>();
  const proposed = useMemo(() => leadConversionProposal(lead), [lead]);
  const preview = useQuery({
    queryKey: [...recordsKey("leads"), "conversion-preview", lead.id],
    queryFn: () => api.get<{ companies: Suggestion[]; contacts: Suggestion[] }>(`/v1/records/leads/${lead.id}/conversion-preview`),
    retry: false,
  });
  const companies = preview.data?.companies ?? [];
  const company = resolveSection(companyChoice, access.company, companies);
  const companyId = company.mode === "existing" ? company.id : "";
  const allContacts = preview.data?.contacts ?? [];
  const contacts = allContacts.filter((record) => record.companyId === companyId);
  // 到达返回上限时无法证明所选公司只有一条匹配；保留入口但要求人工选择。
  const contactUncertain = !!companyId && allContacts.length >= conversionSuggestionLimit && !contactChoice;
  const contact = resolveSection(contactChoice, access.contact && !contactUncertain, contactUncertain ? [] : contacts);
  const companyData = useRecord("companies", companyId).data?.data;
  const previewPending = preview.isPending || preview.isFetching;
  // 查询失败时不默默按“没有匹配”新建；两个选择都需要人工确认。
  const choicesReady = !previewPending && (preview.isSuccess || (!!companyChoice && !!contactChoice));
  const activeStages = dict
    .optionsOf("stage")
    .filter((o) => o.kind !== "won" && o.kind !== "lost")
    .map((o) => o.id);
  const open = useList("opportunities", { filter: { companyId, stageId: activeStages }, pageSize: 1 }, !!companyId && !!activeStages.length);
  const ready =
    access.execute &&
    choicesReady &&
    (company.mode === "existing" ? !!companyId : !!fromApi(company.changes.name ?? proposed.company.name).trim()) &&
    (contact.mode === "existing" ? !!contact.id && !!companyId : !!fromApi(contact.changes.name ?? proposed.contact.name).trim());
  const resetCompany = (next: Section) => {
    if (company.id !== next.id || company.mode !== next.mode) setContact(undefined);
    setCompany(next);
  };
  const submit = async () => {
    if (latch.current || !ready) return;
    latch.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const payload = {
        ...(companyId ? { companyId, overwriteCompanyFields: company.overrides } : { company: company.changes }),
        ...(contact.mode === "existing" ? { contactId: contact.id, overwriteContactFields: contact.overrides } : { contact: contact.changes }),
        createOpportunity: withDeal,
        ...(withDeal && { opportunity: deal }),
      };
      await api.post(`/v1/records/leads/${lead.id}/convert`, payload);
      await Promise.all(
        (["leads", "companies", "contacts", "opportunities", "tasks"] as const).map((object) =>
          qc.invalidateQueries({ queryKey: object === "tasks" ? ["records", "tasks"] : recordsKey(object) }),
        ),
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? [err.message, ...err.details.map((x) => x.message)].join(" · ") : t("records.convertFlow.failed"));
    } finally {
      setBusy(false);
      latch.current = false;
    }
  };
  return (
    <Dialog
      title={t("records.convertFlow.title", { name: lead.name })}
      onClose={() => {
        if (!latch.current) onClose();
      }}
      width={670}
      footer={
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!ready || busy} onClick={submit}>
            {t("records.detail.convert")}
          </Button>
        </>
      }
    >
      <fieldset className="space-y-4" disabled={busy}>
        <p className="text-sm text-muted-foreground">{t("records.convertFlow.hint")}</p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {previewPending && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("records.convertFlow.suggestionsLoading")}
          </p>
        )}
        {preview.isError && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("records.convertFlow.suggestionsUnavailable")}
          </p>
        )}
        <RecordSection
          object="companies"
          keys={companyConversionFields}
          value={company}
          proposed={proposed.company}
          create={access.company}
          suggestions={companies}
          set={resetCompany}
        />
        {contactUncertain && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("records.convertFlow.confirmContact")}
          </p>
        )}
        <RecordSection
          object="contacts"
          keys={contactConversionFields}
          value={contact}
          proposed={proposed.contact}
          create={access.contact}
          companyId={companyId}
          suggestions={contacts}
          set={setContact}
        />
        {access.opportunity && (
          <section className="space-y-3 rounded-lg border p-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={withDeal} onChange={(e) => setWithDeal(e.target.checked)} />
              {t("records.convertFlow.createDeal")}
            </label>
            {!!open.data?.meta.total && (
              <p role="status" className="text-sm">
                {t("records.convertFlow.openDeals", { count: open.data.meta.total })}
              </p>
            )}
            {withDeal && (
              <EditableFields
                object="opportunities"
                keys={opportunityConversionFields}
                values={{ name: companyData?.name ?? company.changes.name ?? proposed.company.name, ...deal }}
                change={(key, value) => setDeal({ ...deal, [key]: value })}
              />
            )}
          </section>
        )}
      </fieldset>
    </Dialog>
  );
}
