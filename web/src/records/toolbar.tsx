// 视图栏（原型 50）：视图页签 + 筛选 / 分组 / 列 / 批量；下面一行是已生效的筛选条件。
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FieldDef } from "../../../shared/objects";
import { countryName, useDict } from "../lib/dict";
import { Icon } from "../ui/icons";
import { Popover } from "../ui/popover";
import { Button, Checkbox, Input } from "../ui/primitives";
import { useToast } from "../ui/feedback";
import { fieldOf, ui, type RecordObject } from "./config";
import { useMemberOptions } from "./data";
import type { ListState } from "./state";
import type { ListKeyword } from "./list-keyword";

type Props = { object: RecordObject; state: ListState; set: (p: Partial<ListState>) => void; dirty: boolean };

/** 某个可筛选 / 可分组字段的取值列表。 */
export function useChoices(object: RecordObject) {
  const d = useDict();
  const members = useMemberOptions().data?.data ?? [];
  return (f: FieldDef): [string, string][] => {
    if (f.type === "option") return d.optionsOf(f.optionSet!).map((o) => [o.id, d.optionLabel(o)]);
    if (f.type === "user") return members.filter((m) => m.status === "active").map((m) => [m.id, m.name]);
    if (f.type === "boolean")
      return [
        ["true", d.t("values.boolean.true")],
        ["false", d.t("values.boolean.false")],
      ];
    if (f.type === "select") return (f.values ?? []).map((v) => [v, d.value(f, v)]);
    void object;
    return [];
  };
}

export function FilterPanel({ object, state, keyword, onClose }: Props & { keyword: ListKeyword; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useDict();
  const choices = useChoices(object);
  const prompt = t(
    object === "contacts"
      ? "records.filterPanel.linkedContactKeywordPh"
      : object === "opportunities"
        ? "records.filterPanel.linkedDealKeywordPh"
        : object === "leads"
          ? "records.filterPanel.contactKeywordPh"
          : object === "companies"
            ? "records.filterPanel.companyKeywordPh"
            : "records.filterPanel.keywordPh",
  );
  const [f, setF] = useState(state.filter);
  const apply = () => {
    if (keyword.composing()) return;
    keyword.flush(keyword.draft, { filter: f });
    onClose();
  };
  const toggle = (k: string, v: string) => {
    const cur = f[k] ?? [];
    setF({ ...f, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  return (
    <div role="group" aria-label={t("records.filterPanel.title")} className="grid gap-3 p-3" style={{ width: "min(560px, calc(100vw - 2rem))" }}>
      <div className="text-sm font-medium">{t("records.filterPanel.title")}</div>
      <Input
        autoFocus
        placeholder={prompt}
        aria-label={prompt}
        value={keyword.draft}
        onChange={(e) => keyword.edit(e.currentTarget.value, (e.nativeEvent as InputEvent).isComposing)}
        onCompositionStart={() => keyword.beginComposition()}
        onCompositionEnd={(e) => keyword.endComposition(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) apply();
        }}
      />
      {ui[object].filters.map((k) => {
        const field = fieldOf(object, k);
        return (
          <div key={k} className="grid gap-1.5">
            <div className="text-xs text-muted-foreground">{d.field(k)}</div>
            <div className="flex flex-wrap gap-1.5">
              {choices(field).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  className={`tv-chip ${(f[k] ?? []).includes(v) ? "border-primary text-primary" : ""}`}
                  onClick={() => toggle(k, v)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {t("records.filterPanel.press")} <span className="tv-kbd">/</span> {t("records.filterPanel.toOpen")}
        </p>
        <div className="flex items-center gap-3">
          <button type="button" className="text-sm hover:underline" onClick={() => (keyword.flush("", { filter: {} }), setF({}))}>
            {t("common.clear")}
          </button>
          <Button small onClick={apply}>
            {t("common.apply")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function GroupMenu({ object, state, set, onClose }: Props & { onClose: () => void }) {
  const { t } = useTranslation();
  const d = useDict();
  const item = (k: string | undefined, label: string, icon: string) => (
    <div key={k ?? "none"} role="menuitem" tabIndex={0} className="tv-menu-item" onClick={() => (set({ group: k, sort: k }), onClose())}>
      <Icon name={icon} />
      <span className="flex-1">{label}</span>
      {state.group === k && <Icon name="check" className="size-4 text-primary" />}
    </div>
  );
  return (
    <div style={{ minWidth: 220 }}>
      <div className="tv-menu-label">{t("records.group")}</div>
      {item(undefined, t("records.noGroup"), "x")}
      {ui[object].groupable.map((k) => item(k, d.field(k), k === "ownerId" ? "user" : k === "country" ? "globe" : "circle-dot"))}
    </div>
  );
}

function ColumnsPanel({ object, state, set }: Props) {
  const { t } = useTranslation();
  const d = useDict();
  const all = [...new Set([...state.cols, ...ui[object].columns, ...d.fieldsOf(object).map((f) => f.key), "createdAt", "updatedAt"])].filter(
    (k) => !["message", "companyDescription", "description", "custom"].includes(k),
  );
  const move = (k: string, dir: -1 | 1) => {
    const cols = [...state.cols];
    const i = cols.indexOf(k);
    const j = i + dir;
    if (i < 1 || j < 1 || j >= cols.length) return;
    [cols[i], cols[j]] = [cols[j]!, cols[i]!];
    set({ cols });
  };
  return (
    <div className="grid max-h-[70vh] gap-0.5 overflow-y-auto p-1" style={{ width: 280 }}>
      <div className="flex items-center justify-between px-2 py-1">
        <span className="text-xs text-muted-foreground">{t("records.columnsTitle")}</span>
        <button type="button" className="text-xs text-primary" onClick={() => set({ cols: ui[object].columns })}>
          {t("records.resetColumns")}
        </button>
      </div>
      {all.map((k) => {
        const on = state.cols.includes(k);
        const locked = k === "name";
        return (
          <div key={k} className="tv-menu-item">
            <span className="flex-1">{d.field(k, object)}</span>
            {on && !locked && (
              <>
                <button type="button" aria-label="上移" onClick={() => move(k, -1)}>
                  <Icon name="chevron-up" />
                </button>
                <button type="button" aria-label="下移" onClick={() => move(k, 1)}>
                  <Icon name="chevron-down" />
                </button>
              </>
            )}
            {locked ? (
              <Icon name="lock" className="size-3.5" />
            ) : (
              <Checkbox label={d.field(k, object)} checked={on} onChange={() => set({ cols: on ? state.cols.filter((x) => x !== k) : [...state.cols, k] })} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function PopButton({
  icon,
  label,
  children,
  align = "end",
}: {
  icon: string;
  label: string;
  align?: "start" | "end";
  children: (close: () => void) => React.ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <span ref={ref} className="inline-flex">
        <Button variant="outline" small icon={icon} aria-expanded={open} onClick={() => setOpen(!open)}>
          {label}
        </Button>
      </span>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} align={align}>
        {children(() => setOpen(false))}
      </Popover>
    </>
  );
}

export function ViewBar(props: Props & { keyword: ListKeyword }) {
  const { object, state, set, dirty } = props;
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <div className="tv-viewbar flex-wrap">
      <a className="on">
        <Icon name="list" />
        {t(`objects.${object}.all`)}
      </a>
      <a title={t("records.views.saveViewSoon")} onClick={() => toast(t("records.views.saveViewSoon"))}>
        <Icon name="plus" />
      </a>
      <div className="ml-auto flex flex-wrap items-center gap-1.5 py-1">
        {dirty && (
          <>
            <span className="mr-1 text-xs text-muted-foreground">{t("records.views.unsaved")}</span>
            <Button variant="ghost" small onClick={() => set({ q: "", filter: {}, group: undefined, sort: undefined })}>
              {t("records.views.discard")}
            </Button>
          </>
        )}
        <PopButton icon="list-filter" label={t("records.advancedFilter")}>
          {(close) => <FilterPanel {...props} onClose={close} />}
        </PopButton>
        {state.mode === "list" && (
          <>
            <PopButton icon="rows-3" label={t("records.group")}>
              {(close) => <GroupMenu {...props} onClose={close} />}
            </PopButton>
            <PopButton icon="columns-3" label={t("records.columns")}>
              {() => <ColumnsPanel {...props} />}
            </PopButton>
            <Button variant="outline" small icon="square-check" onClick={() => set({ bulk: !state.bulk })} aria-pressed={state.bulk}>
              {t("records.bulk")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** 已生效的条件，单条可删、可一键清空（R-04）。 */
export function FilterChips({ object, state, set }: Props) {
  const { t, i18n } = useTranslation();
  const d = useDict();
  const choices = useChoices(object);
  const entries = Object.entries(state.filter);
  if (!entries.length && !state.q) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {state.q && (
        <span className="tv-chip">
          <Icon name="search" />
          <b>{t("records.filterPanel.keyword")}</b> {state.q}
          <button type="button" aria-label={t("common.clear")} onClick={() => set({ q: "" })}>
            <Icon name="x" />
          </button>
        </span>
      )}
      {entries.map(([k, vs]) => {
        const field = fieldOf(object, k);
        const names = new Map(choices(field));
        return (
          <span key={k} className="tv-chip">
            <Icon name="list-filter" />
            <b>{d.field(k)}</b> {t("records.filterPanel.is")}{" "}
            {vs.map((v) => names.get(v) ?? (field.type === "country" ? countryName(v, i18n.language) : v)).join("、")}
            <button type="button" aria-label={t("common.clear")} onClick={() => set({ filter: Object.fromEntries(entries.filter(([x]) => x !== k)) })}>
              <Icon name="x" />
            </button>
          </span>
        );
      })}
      <Button variant="ghost" small onClick={() => set({ q: "", filter: {} })}>
        {t("common.clear")}
      </Button>
    </div>
  );
}
