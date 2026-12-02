// 列表表格（原版 05 快照）：表头可排序、名称列链接到详情、批量模式多一列勾选框、分组时插入分组行。
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { useDict } from "../lib/dict";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Checkbox } from "../ui/primitives";
import { FieldValue, recordTitle } from "./cells";
import { fieldOf, ui, type RecordObject } from "./config";
import type { Group, Labels, Row } from "./data";

type Props = {
  object: RecordObject;
  rows: Row[];
  labels?: Labels;
  cols: string[];
  sort?: string;
  onSort: (s: string | undefined) => void;
  group?: string;
  groups?: Group[];
  groupLabels?: Record<string, string>;
  selected?: Set<string>;
  onSelect?: (ids: string[], on: boolean) => void;
};

const groupKey = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

export function RecordTable({ object, rows, labels, cols, sort, onSort, group, groups, groupLabels, selected, onSelect }: Props) {
  const { t } = useTranslation();
  const d = useDict();
  const nav = useNavigate();
  const cfg = ui[object];
  const title = (k: string) => (cfg.columnTitle?.[k] ? t(cfg.columnTitle[k]) : d.field(k, object));
  const allOn = !!selected && rows.length > 0 && rows.every((r) => selected.has(r.id));
  const sortOf = (k: string) => (sort === k ? "ascending" : sort === `-${k}` ? "descending" : "none");
  const nextSort = (k: string) => (sort === k ? `-${k}` : sort === `-${k}` ? undefined : k);

  const sections: { key: string; rows: Row[] }[] = [];
  if (group) {
    for (const r of rows) {
      const k = groupKey(r[group]);
      const last = sections.at(-1);
      if (last && last.key === k) last.rows.push(r);
      else sections.push({ key: k, rows: [r] });
    }
    // 单选字段按选项顺序排组（原版：新线索、跟进中、培育中…）；其余保持接口顺序。
    if (fieldOf(object, group).type === "option") sections.sort((a, b) => (d.option(a.key)?.sort ?? 1e9) - (d.option(b.key)?.sort ?? 1e9));
  } else sections.push({ key: "", rows });
  const groupTitle = (k: string) => {
    if (!k) return t("records.groupEmpty");
    const f = fieldOf(object, group!);
    if (f.type === "option") return d.optionLabel(d.option(k));
    return groupLabels?.[k] ?? d.value(f, k);
  };

  return (
    <div className={N.r_tableFrame}>
      <div data-slot="table-container" className="relative w-full overflow-x-auto">
        <table data-slot="table" className="w-full caption-bottom text-sm">
          <thead data-slot="table-header" className="[&_tr]:border-b">
            <tr data-slot="table-row" className={N.r_trHead}>
              {selected && (
                <th data-slot="table-head" className={N.r_th} style={{ width: 36 }}>
                  <Checkbox
                    label={t("records.bulkBar.selectAll")}
                    checked={allOn}
                    onChange={(on) =>
                      onSelect?.(
                        rows.map((r) => r.id),
                        on,
                      )
                    }
                  />
                </th>
              )}
              {cols.map((k) => (
                <th key={k} data-slot="table-head" className={N.r_th} aria-sort={sortOf(k)}>
                  <button type="button" className={N.r_thSort} onClick={() => onSort(nextSort(k))}>
                    {title(k)}
                    <Icon
                      name={sortOf(k) === "ascending" ? "arrow-up" : sortOf(k) === "descending" ? "arrow-down" : "chevrons-up-down"}
                      className={sortOf(k) === "none" ? N.r_thSortIcon : "size-3 shrink-0"}
                    />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody data-slot="table-body" className="[&_tr:last-child]:border-0">
            {!rows.length && (
              <tr data-slot="table-row" className={N.r_tr}>
                <td data-slot="table-cell" colSpan={cols.length + 1} className="h-24 p-2 text-center text-muted-foreground">
                  {t("common.empty")}
                </td>
              </tr>
            )}
            {sections.map((s) => (
              <Fragment key={s.key || "_"}>
                {group && (
                  <tr data-slot="table-row" className={`${N.r_tr} bg-muted/40`}>
                    <td data-slot="table-cell" colSpan={cols.length + 1} className="p-2 font-medium">
                      <Icon name="chevron-down" className="mr-1 -mt-0.5 inline size-4" />
                      {groupTitle(s.key)}
                      <span className="ml-1 text-muted-foreground tabular-nums">
                        {groups?.find((g) => groupKey(g.value) === s.key)?.count ?? s.rows.length}
                      </span>
                    </td>
                  </tr>
                )}
                {s.rows.map((r) => (
                  <tr
                    key={r.id}
                    data-slot="table-row"
                    data-state={selected?.has(r.id) ? "selected" : undefined}
                    className={`${N.r_tr} cursor-pointer`}
                    onClick={() => (selected ? onSelect?.([r.id], !selected.has(r.id)) : nav(`/${object}/${r.id}`))}
                  >
                    {selected && (
                      <td data-slot="table-cell" className={N.r_td} style={{ width: 36 }}>
                        <Checkbox label={r.name} checked={selected.has(r.id)} onChange={(on) => onSelect?.([r.id], on)} />
                      </td>
                    )}
                    {cols.map((k) => (
                      <td key={k} data-slot="table-cell" className={N.r_td}>
                        {k === "name" ? (
                          <span className={N.r_cellStack}>
                            <Link
                              className={N.r_cellLink}
                              title={recordTitle(object, r, labels)}
                              to={`/${object}/${r.id}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {recordTitle(object, r, labels)}
                            </Link>
                          </span>
                        ) : k === "jobTitle" ? (
                          <span className={N.r_cellWrap}>{String(r[k] ?? "")}</span>
                        ) : (
                          <FieldValue field={fieldOf(object, k)} row={r} labels={labels} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className={N.r_pager}>
      <span>{t("common.pageOf", { page, pages: Math.max(1, pages) })}</span>
      <div className="flex gap-2">
        <button
          type="button"
          data-slot="button"
          className={N.r_pagerButton}
          disabled={page <= 1}
          data-disabled={page <= 1 ? "" : undefined}
          onClick={() => onPage(page - 1)}
        >
          {t("common.prevPage")}
        </button>
        <button
          type="button"
          data-slot="button"
          className={N.r_pagerButton}
          disabled={page >= pages}
          data-disabled={page >= pages ? "" : undefined}
          onClick={() => onPage(page + 1)}
        >
          {t("common.nextPage")}
        </button>
      </div>
    </div>
  );
}
