import { Menu } from "@base-ui/react/menu";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, boundTenantId } from "../lib/api";
import { useDict } from "../lib/dict";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Input } from "../ui/primitives";
import { fieldOf } from "./config";
import type { ListKeyword } from "./list-keyword";
import type { ListState } from "./state";

const dimensions = {
  leads: ["statusId", "ownerId", "source"],
  opportunities: ["stageId", "ownerId", "source"],
  companies: ["statusId", "ownerId", "source"],
  contacts: ["ownerId", "employed", "source"],
} as const;
type QuickObject = keyof typeof dimensions;
type DimensionKey = (typeof dimensions)[QuickObject][number];
const promptKey: Record<QuickObject, string> = {
  leads: "records.filterPanel.leadQuickKeywordPh",
  opportunities: "records.filterPanel.opportunityQuickKeywordPh",
  companies: "records.filterPanel.companyKeywordPh",
  contacts: "records.filterPanel.contactQuickKeywordPh",
};
type Choice = readonly [value: string, label: string];
type DimensionProps = { label: string; value: string; choices: readonly Choice[]; choose: (value: string) => void };
const itemClass = "tv-menu-item w-full justify-between text-left data-[highlighted]:bg-hover";

function keepTyping(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "ArrowDown") {
    const item = e.currentTarget.closest('[role="menu"]')?.querySelector<HTMLElement>('[role^="menuitem"]');
    if (item) {
      e.preventDefault();
      e.stopPropagation();
      item.focus();
    }
    return;
  }
  if (e.key !== "Escape" && e.key !== "Tab" && e.key !== "ArrowUp") e.stopPropagation();
}

function ChoiceList({ choices, value, choose }: Omit<DimensionProps, "label">) {
  return (
    <Menu.RadioGroup value={value} onValueChange={(next) => choose(String(next))}>
      {choices.map(([id, title]) => (
        <Menu.RadioItem key={id} value={id} className={itemClass} closeOnClick>
          {title}
          <Menu.RadioItemIndicator>
            <Icon name="check" />
          </Menu.RadioItemIndicator>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}

function DimensionTrigger({ label }: { label: string }) {
  return (
    <Menu.SubmenuTrigger className={itemClass}>
      {label}
      <Icon name="chevron-right" />
    </Menu.SubmenuTrigger>
  );
}

function Dimension(props: DimensionProps) {
  return (
    <Menu.SubmenuRoot>
      <DimensionTrigger label={props.label} />
      <Menu.Portal>
        <Menu.Positioner className="z-50" sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="tv-menu max-h-72 w-48 min-w-0 overflow-y-auto">
            <ChoiceList {...props} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
  );
}

function Owners({ label, value, choose }: Omit<DimensionProps, "choices">) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [term, setTerm] = useState("");
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    if (!open || composing) return;
    const timer = window.setTimeout(() => setTerm(draft.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [draft, open, composing]);
  const tenant = boundTenantId();
  const owners = useQuery({
    queryKey: ["record-quick-filter-owners", tenant, term, value],
    enabled: open && Boolean(tenant),
    queryFn: async () => {
      const query = new URLSearchParams({ status: "active", limit: "30" });
      if (term) query.set("q", term);
      if (value) query.set("ids", value);
      return api.get<{ data: { id: string; name: string }[]; hasMore: boolean }>("/v1/members/options?" + query);
    },
    staleTime: 30_000,
  });
  return (
    <Menu.SubmenuRoot
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDraft("");
          setTerm("");
          setComposing(false);
        }
      }}
    >
      <DimensionTrigger label={label} />
      <Menu.Portal>
        <Menu.Positioner className="z-50" sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="tv-menu max-h-72 w-48 min-w-0 overflow-y-auto">
            <Input
              value={draft}
              maxLength={100}
              placeholder={t("records.quickOwnerSearch")}
              aria-label={t("records.quickOwnerSearch")}
              onChange={(e) => setDraft(e.currentTarget.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(e) => {
                setDraft(e.currentTarget.value);
                setComposing(false);
              }}
              onKeyDown={keepTyping}
            />
            {owners.isError ? (
              <p role="status" className="tv-menu-label">
                {t("records.quickOwnerError")}
              </p>
            ) : !owners.isFetching && owners.data?.data.length === 0 ? (
              <p role="status" className="tv-menu-label">
                {t("records.quickOwnerEmpty")}
              </p>
            ) : null}
            <ChoiceList choices={(owners.data?.data ?? []).map((p) => [p.id, p.name])} value={value} choose={choose} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
  );
}

export const hasRecordQuickFilter = (object: string): object is QuickObject => Object.hasOwn(dimensions, object);

export function RecordQuickFilter({
  object,
  state,
  keyword,
  open,
  onOpenChange,
  set,
}: {
  object: QuickObject;
  state: ListState;
  keyword: ListKeyword;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  set: (patch: Partial<ListState>) => void;
}) {
  const { t } = useTranslation();
  const dict = useDict();
  // 命中一个维度只替换这一项，不丢掉高级筛选已选的其他字段。
  const props = (key: DimensionKey) => ({
    label: dict.field(key === "stageId" ? "statusId" : key),
    value: state.filter[key]?.length === 1 ? state.filter[key][0]! : "",
    choose: (id: string) => set({ filter: { ...state.filter, [key]: [id] } }),
  });
  const optionsFor = (key: Exclude<DimensionKey, "ownerId">): Choice[] => {
    const field = fieldOf(object, key);
    if (field.type === "option") return dict.optionsOf(field.optionSet!).map((option) => [option.id, dict.optionLabel(option)]);
    const values = field.type === "boolean" ? ["true", "false"] : (field.values ?? []);
    return values.map((id) => [id, dict.value(field, id)]);
  };
  const prompt = t(promptKey[object]);
  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) keyword.cancelComposition();
        onOpenChange(next);
      }}
      modal={false}
    >
      <Menu.Trigger data-slot="dropdown-menu-trigger" className={N.r_filterButton} aria-label={t("records.filter")} title={t("records.filter")}>
        <Icon name="funnel" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-50" align="start" sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="tv-menu w-56 min-w-0">
            <div className="border-b p-1">
              <Input
                autoFocus
                value={keyword.draft}
                placeholder={prompt}
                aria-label={prompt}
                className="h-7"
                onChange={(e) => keyword.edit(e.currentTarget.value, (e.nativeEvent as InputEvent).isComposing)}
                onCompositionStart={() => keyword.beginComposition()}
                onCompositionEnd={(e) => keyword.endComposition(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && !keyword.composing()) {
                    e.preventDefault();
                    e.stopPropagation();
                    keyword.flush(keyword.draft);
                    onOpenChange(false);
                  } else keepTyping(e);
                }}
              />
            </div>
            {dimensions[object].map((key) =>
              key === "ownerId" ? <Owners key={key} {...props(key)} /> : <Dimension key={key} {...props(key)} choices={optionsFor(key)} />,
            )}
            {state.q || Object.keys(state.filter).length ? (
              <>
                <div className="tv-menu-sep" role="separator" />
                <Menu.Item className={itemClass} onClick={() => set({ q: "", filter: {} })}>
                  {t("records.quickFilterClear")}
                </Menu.Item>
              </>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
