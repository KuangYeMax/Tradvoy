// 线索 / 公司 / 联系人 / 商机的列表页：原版 05 快照的页头和表格，加上原型 50～54 的视图栏、筛选、分组、列、批量。
import { Placeholder } from "../pages/Placeholder";
import { usePage } from "../shell/AppShell";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { N } from "../ui/noco.gen";
import { Popover } from "../ui/popover";
import { BulkBar } from "./bulk";
import { isRecordObject, ui, type RecordObject } from "./config";
import { useGroups, useList } from "./data";
import { NewRecordDialog } from "./form";
import { hasRecordQuickFilter, RecordQuickFilter } from "./record-quick-filter";
import { RecordHeader } from "./header";
import { Kanban } from "./Kanban";
import { useLeadBoardInitial } from "./lead-board";
import { apiFilter, useListState } from "./state";
import { useListKeyword } from "./list-keyword";
import { Pager, RecordTable } from "./table";
import { FilterChips, FilterPanel, ViewBar } from "./toolbar";

const PAGE_SIZE = 50;

export function RecordListRoute() {
  const { object } = useParams();
  if (!isRecordObject(object)) return <Placeholder />;
  return <ListPage key={object} object={object} />;
}

function ListPage({ object }: { object: RecordObject }) {
  const { t } = useTranslation();
  const { state, set: setState, dirty } = useListState(object);
  usePage([{ label: t(`objects.${object}.title`), to: `/${object}` }]);
  const [creating, setCreating] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const quickFilter = hasRecordQuickFilter(object);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const write: typeof setState = (p) => {
    if (p.bulk === false || p.mode) setSelected(new Set());
    setState(p);
  };
  const keyword = useListKeyword(state.q, write);
  const set: typeof setState = (p) => (p.q === undefined ? write(p) : keyword.flush(p.q, p));
  const filterAnchor = useRef<HTMLDivElement>(null);
  const params = { q: state.q || undefined, scope: state.scope, filter: apiFilter(state.filter) };
  const list = useList(object, { ...params, page: state.page, pageSize: PAGE_SIZE, sort: state.sort }, state.mode === "list");
  const board = ui[object].board;
  const useInitial = object === "leads" && state.mode === "kanban" && state.scope === "team" && !state.q && !Object.keys(params.filter).length;
  const initial = useLeadBoardInitial(useInitial);
  const boot = useInitial && initial.data?.mode === "batch" ? initial.data : undefined;
  const bootLoading = useInitial && initial.isPending && !initial.isError;
  const groups = useGroups(object, state.mode === "kanban" ? (boot || bootLoading ? undefined : board) : state.group, params);
  const total = state.mode === "list" ? list.data?.meta.total : (boot?.total ?? groups.data?.data.reduce((n, g) => n + g.count, 0));
  const rows = useMemo(() => list.data?.data ?? [], [list.data]);

  // 「/」打开筛选（原版快捷键）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) &&
        !el.isContentEditable &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        e.preventDefault();
        setFilterOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onSelect = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  const groupLabels = groups.data?.labels ? { ...groups.data.labels.options, ...groups.data.labels.users, ...groups.data.labels.records } : undefined;

  return (
    <main className={state.mode === "kanban" ? N.k_mainFull : N.r_main}>
      <RecordHeader
        object={object}
        total={total}
        state={state}
        set={set}
        onNew={() => setCreating(true)}
        onFilter={() => setFilterOpen(!filterOpen)}
        quickFilter={
          quickFilter ? (
            <RecordQuickFilter object={object} state={state} keyword={keyword} open={filterOpen} onOpenChange={setFilterOpen} set={set} />
          ) : undefined
        }
      />
      <div className="relative space-y-3" ref={filterAnchor}>
        <ViewBar object={object} state={state} set={set} dirty={dirty} keyword={keyword} />
        <FilterChips object={object} state={state} set={set} dirty={dirty} />
      </div>
      {!quickFilter && (
        <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} align="end" className="tv-pop">
          <FilterPanel object={object} state={state} set={set} dirty={dirty} keyword={keyword} onClose={() => setFilterOpen(false)} />
        </Popover>
      )}
      {state.mode === "kanban" ? (
        <Kanban object={object} params={params} groups={groups.data?.data} initial={boot} initialLoading={bootLoading} />
      ) : (
        <>
          <RecordTable
            object={object}
            rows={rows}
            labels={list.data?.labels}
            cols={state.cols}
            sort={state.sort}
            onSort={(sort) => set({ sort })}
            group={state.group}
            groups={groups.data?.data}
            groupLabels={groupLabels}
            selected={state.bulk ? selected : undefined}
            onSelect={onSelect}
          />
          <Pager page={state.page} pages={Math.ceil((total ?? 0) / PAGE_SIZE)} onPage={(page) => set({ page })} />
        </>
      )}
      {state.bulk && state.mode === "list" && (
        <BulkBar object={object} ids={[...selected]} onDone={() => setSelected(new Set())} onExit={() => set({ bulk: false })} />
      )}
      {creating && <NewRecordDialog object={object} onClose={() => setCreating(false)} />}
    </main>
  );
}
