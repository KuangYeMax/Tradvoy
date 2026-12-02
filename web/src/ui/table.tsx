// 数据表（原版 data-table 结构）：表头（可排序列）、行、底部「每页行数 + 翻页」条。
// 默认在前端分页排序（只适合确定很小的表）；传 server 时翻页、每页行数、排序都交给服务端查询，总数用服务端的 meta.total。
import { useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { N } from "./noco.gen";

export type Column<T> = { key: string; title: ReactNode; render: (row: T) => ReactNode; align?: "right"; sort?: (row: T) => string };
const pageSizes = [10, 20, 50, 100];

/** 服务端分页：page 从 1 开始；sort 形如 "name" / "-name"。 */
export type ServerPaging = {
  page: number;
  pageSize: number;
  total: number;
  sort?: string;
  onChange: (next: { page: number; pageSize: number; sort?: string }) => void;
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty = "暂无数据",
  footer = true,
  server,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  empty?: string;
  footer?: boolean;
  server?: ServerPaging;
}) {
  const [localSort, setLocalSort] = useState<{ key: string; desc: boolean }>();
  const [localSize, setLocalSize] = useState(20);
  const [localPage, setLocalPage] = useState(0);
  const sort = server ? (server.sort ? { key: server.sort.replace(/^-/, ""), desc: server.sort.startsWith("-") } : undefined) : localSort;
  const pageSize = server ? server.pageSize : localSize;
  const by = columns.find((c) => c.key === sort?.key)?.sort;
  const sorted = !server && by ? [...rows].sort((a, b) => by(a).localeCompare(by(b), "zh-CN") * (sort?.desc ? -1 : 1)) : rows;
  const pages = Math.max(1, Math.ceil((server ? server.total : sorted.length) / pageSize));
  const current = Math.min(server ? server.page - 1 : localPage, pages - 1);
  const shown = footer && !server ? sorted.slice(current * pageSize, (current + 1) * pageSize) : sorted;
  const setPage = (p: number) => (server ? server.onChange({ page: p + 1, pageSize, sort: server.sort }) : setLocalPage(p));
  const setPageSize = (n: number) => (server ? server.onChange({ page: 1, pageSize: n, sort: server.sort }) : (setLocalSize(n), setLocalPage(0)));
  const toggle = (key: string) => {
    const next = sort?.key === key ? { key, desc: !sort.desc } : { key, desc: false };
    if (server) server.onChange({ page: 1, pageSize, sort: `${next.desc ? "-" : ""}${key}` });
    else setLocalSort(next);
  };
  const nav: [string, number, boolean][] = [
    ["chevrons-left", 0, current === 0],
    ["chevron-left", current - 1, current === 0],
    ["chevron-right", current + 1, current >= pages - 1],
    ["chevrons-right", pages - 1, current >= pages - 1],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className={N.tableFrame}>
        <div data-slot="table-container" className={N.c_table_container}>
          <table data-slot="table" className={N.c_table}>
            <thead data-slot="table-header" className={N.c_table_header}>
              <tr data-slot="table-row" className={N.c_table_row}>
                {columns.map((c) => (
                  <th key={c.key} data-slot="table-head" className={N.c_table_head} style={c.align ? { textAlign: c.align } : undefined}>
                    {c.sort ? (
                      <button type="button" data-slot="button" className={N.sortHeaderButton} onClick={() => toggle(c.key)}>
                        <span>{c.title}</span>
                        <Icon name={sort?.key !== c.key ? "chevrons-up-down" : sort.desc ? "arrow-down" : "arrow-up"} />
                      </button>
                    ) : (
                      c.title
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody data-slot="table-body" className={N.c_table_body}>
              {shown.length === 0 ? (
                <tr data-slot="table-row" className={N.c_table_row}>
                  <td data-slot="table-cell" className={`${N.c_table_cell} h-24 text-center text-muted-foreground`} colSpan={columns.length}>
                    {empty}
                  </td>
                </tr>
              ) : (
                shown.map((r) => (
                  <tr key={rowKey(r)} data-slot="table-row" className={N.c_table_row}>
                    {columns.map((c) => (
                      <td key={c.key} data-slot="table-cell" className={N.c_table_cell} style={c.align ? { textAlign: c.align } : undefined}>
                        {c.render(r)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {footer && (
        <div data-slot="data-table-footer">
          <div className={N.tableFooter}>
            <div className="flex-1 text-sm text-muted-foreground" />
            <div className={N.footerSizes}>
              <div className={N.footerSizeGroup}>
                <p className="text-sm font-medium whitespace-nowrap">每页行数</p>
                <span className="relative">
                  <select
                    data-slot="select-trigger"
                    data-size="sm"
                    aria-label="每页行数"
                    className={`${N.pageSizeTrigger} w-[70px]`}
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                  >
                    {pageSizes.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron-down" className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" />
                </span>
              </div>
              <p className="text-sm font-medium whitespace-nowrap">
                第 {current + 1} 页，共 {pages} 页
              </p>
              <div className="flex items-center gap-2">
                {nav.map(([icon, to, disabled]) => (
                  <button
                    key={icon}
                    type="button"
                    data-slot="button"
                    disabled={disabled}
                    className={N.pageButtonDisabled}
                    aria-label={icon}
                    onClick={() => setPage(to)}
                  >
                    <Icon name={icon} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function RowMenuButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" data-slot="dropdown-menu-trigger" aria-haspopup="menu" aria-label={label} className={N.rowMenuButton} onClick={onClick}>
      <Icon name="ellipsis-vertical" />
    </button>
  );
}
