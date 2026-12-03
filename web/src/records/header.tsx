// 记录页顶部（原版 05 / 04 快照）：标题和条数、团队 / 我负责的、列表 / 看板、导入导出、筛选、新建。
import { useTranslation } from "react-i18next";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { cx } from "../ui/primitives";
import { ui, type RecordObject } from "./config";
import type { ListState } from "./state";

export function Tabs({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { value: string; text?: string; icon?: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div data-orientation="horizontal" data-slot="tabs" className={N.r_tabs}>
      <div role="tablist" data-slot="tabs-list" data-variant="default" aria-label={label} className={N.r_tabsList}>
        {items.map((it) => (
          <button
            key={it.value}
            type="button"
            role="tab"
            data-slot="tabs-trigger"
            aria-selected={it.value === value}
            data-active={it.value === value ? "" : undefined}
            aria-label={it.icon ? it.text : undefined}
            title={it.icon ? it.text : undefined}
            className={N.r_tabsTrigger}
            onClick={() => onChange(it.value)}
          >
            {it.icon ? <Icon name={it.icon} /> : it.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RecordHeader({
  object,
  total,
  state,
  set,
  onNew,
  onFilter,
  onExport,
  exporting = false,
}: {
  object: RecordObject;
  total?: number;
  state: ListState;
  set: (p: Partial<ListState>) => void;
  onNew: () => void;
  onFilter: () => void;
  onExport?: () => void;
  exporting?: boolean;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const soon = () => toast("CSV 导入导出随 M1 后续交付");
  return (
    <header className={N.r_header}>
      <div className={N.r_headerLeft}>
        <div className={N.r_headerLeftRow}>
          <div role="heading" aria-level={1} className={N.r_title}>
            {t(`objects.${object}.title`)}
            <span className={N.r_count}>{total ?? ""}</span>
          </div>
        </div>
      </div>
      <div className={N.r_actions}>
        <Tabs
          label={t("records.whose")}
          value={state.scope}
          onChange={(v) => set({ scope: v as ListState["scope"] })}
          items={[
            { value: "team", text: t("records.team") },
            { value: "mine", text: t("records.mine") },
          ]}
        />
        {ui[object].board && (
          <Tabs
            label={t("records.list")}
            value={state.mode}
            onChange={(v) => set({ mode: v as ListState["mode"], bulk: false, group: undefined })}
            items={[
              { value: "list", text: t("records.list"), icon: "layout-list" },
              { value: "kanban", text: t("records.kanban"), icon: "columns-3" },
            ]}
          />
        )}
        <div className={N.r_iconGroup}>
          <button type="button" data-slot="button" aria-label={t("records.import")} title={t("records.import")} className={N.r_iconButton} onClick={soon}>
            <Icon name="upload" />
          </button>
          {onExport && (
            <button
              type="button"
              data-slot="button"
              aria-label={t(exporting ? "records.exporting" : "records.export")}
              title={t("records.export")}
              className={N.r_iconButton}
              onClick={onExport}
              disabled={exporting}
            >
              <Icon name="download" />
            </button>
          )}
        </div>
        <div className={N.r_filterWrap}>
          <button
            type="button"
            data-slot="dropdown-menu-trigger"
            aria-label={t("records.filter")}
            title={t("records.filter")}
            className={cx(N.r_filterButton)}
            onClick={onFilter}
          >
            <Icon name="funnel" />
          </button>
        </div>
        <button type="button" data-slot="button" className={N.r_newButton} onClick={onNew}>
          <Icon name="plus" />
          {t(`objects.${object}.new`)}
        </button>
      </div>
    </header>
  );
}
