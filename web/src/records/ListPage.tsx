// 线索 / 公司 / 联系人 / 商机的列表页：原版 05 快照的页头和表格，加上原型 50～54 的视图栏、筛选、分组、列、批量。
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Button } from "../ui/primitives";
import { Placeholder } from "../pages/Placeholder";
import { usePage } from "../shell/AppShell";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams, useSearchParams } from "react-router";
import { N } from "../ui/noco.gen";
import { Popover } from "../ui/popover";
import { BulkBar } from "./bulk";
import { isRecordObject, ui, type RecordObject } from "./config";
import { useGroups, useList } from "./data";
import { NewRecordDialog } from "./form";
import { RecordHeader } from "./header";
import { Kanban } from "./Kanban";
import { apiFilter, useListState, type ListState } from "./state";
import { viewListState, type SavedView } from "./saved-view-state";
import { SavedViewCreator } from "./SavedViewCreator";
import { SavedViewPicker } from "./SavedViewPicker";
import { Pager, RecordTable } from "./table";
import { FilterChips, FilterPanel, ViewBar } from "./toolbar";

const PAGE_SIZE = 50;

export function RecordListRoute() {
  const { object } = useParams();
  if (!isRecordObject(object)) return <Placeholder />;
  return <RecordViewRoute key={object} object={object} />;
}

function RecordViewRoute({ object }: { object: RecordObject }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const id = params.get("sv");
  const [discardVersion, setDiscardVersion] = useState(0);
  const selected = useQuery({
    queryKey: ["saved-views", object, "active", id],
    queryFn: () => api.get<{ data: SavedView }>("/v1/views/" + encodeURIComponent(id!) + "?" + new URLSearchParams({ object })),
    enabled: Boolean(id),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const choose = (viewId: string) => setParams({ sv: viewId }, { replace: true });
  const leave = () => setParams({}, { replace: true });
  const discard = async () => {
    // Recheck the server instead of restoring a possibly revoked in-memory snapshot.
    const fresh = await selected.refetch({ cancelRefetch: false });
    if (fresh.isSuccess) setDiscardVersion((version) => version + 1);
  };
  if (id) {
    const view = selected.data?.data;
    // Even a warm browser cache cannot authorize restoration. Wait for the current read.
    if (selected.isFetching || selected.isPending) {
      return (
        <main className={N.r_main}>
          <p role="status">{t("records.savedViews.loading")}</p>
        </main>
      );
    }
    if (selected.isError || !selected.isFetchedAfterMount || view?.configurationRestricted !== false || view.id !== id) {
      return (
        <main className={N.r_main}>
          <p role="status">{t("records.savedViews.restoreUnavailable")}</p>
          <Button variant="outline" onClick={leave}>
            {t("records.savedViews.backToList")}
          </Button>
        </main>
      );
    }
    return (
      <ListPage
        key={id + ":" + discardVersion}
        object={object}
        onChoose={choose}
        onLeave={leave}
        onDiscard={() => void discard()}
        saved={{ name: view.name, state: viewListState(object, view.state) }}
      />
    );
  }
  return <ListPage key="default" object={object} onChoose={choose} />;
}

function ListPage({
  object,
  saved,
  onChoose,
  onLeave,
  onDiscard,
}: {
  object: RecordObject;
  saved?: { name: string; state: ListState };
  onChoose: (id: string) => void;
  onLeave?: () => void;
  onDiscard?: () => void;
}) {
  const { t } = useTranslation();
  const { state, set: setState, dirty, temporary } = useListState(object, saved?.state);
  usePage([{ label: t(`objects.${object}.title`), to: `/${object}` }]);
  const set: typeof setState = (p) => {
    if (p.bulk === false || p.mode) setSelected(new Set());
    setState(p);
  };
  const [creating, setCreating] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filterAnchor = useRef<HTMLDivElement>(null);
  const params = { q: state.q || undefined, scope: state.scope, filter: apiFilter(state.filter) };
  const list = useList(object, { ...params, page: state.page, pageSize: PAGE_SIZE, sort: state.sort }, state.mode === "list");
  const board = ui[object].board;
  const groups = useGroups(object, state.mode === "kanban" ? board : state.group, params);
  const total = state.mode === "list" ? list.data?.meta.total : groups.data?.data.reduce((n, g) => n + g.count, 0);
  const rows = useMemo(() => list.data?.data ?? [], [list.data]);

  // 「/」打开筛选（原版快捷键）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) {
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
      <RecordHeader object={object} total={total} state={state} set={set} onNew={() => setCreating(true)} onFilter={() => setFilterOpen(!filterOpen)} />
      <div className="relative space-y-3" ref={filterAnchor}>
        <ViewBar object={object} state={state} set={set} dirty={dirty} />
        <div className="flex flex-wrap items-center gap-2">
          {saved ? (
            <Button variant="outline" small onClick={onLeave}>
              {t("records.savedViews.backToList")}
            </Button>
          ) : null}
          <SavedViewPicker object={object} onChoose={onChoose} />
          <SavedViewCreator object={object} state={state} />
        </div>
        {saved ? <p role="status">{t("records.savedViews.active", { name: saved.name })}</p> : null}
        {saved && temporary ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status">{t("records.savedViews.temporary")}</p>
            <Button variant="outline" small onClick={onDiscard}>
              {t("records.savedViews.discard")}
            </Button>
          </div>
        ) : null}
        <FilterChips object={object} state={state} set={set} dirty={dirty} />
      </div>
      <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} align="end" className="tv-pop">
        <FilterPanel object={object} state={state} set={set} dirty={dirty} onClose={() => setFilterOpen(false)} />
      </Popover>
      {state.mode === "kanban" ? (
        <Kanban object={object} params={params} groups={groups.data?.data} />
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
