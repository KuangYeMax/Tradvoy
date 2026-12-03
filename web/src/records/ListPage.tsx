// 线索 / 公司 / 联系人 / 商机的列表页：原版 05 快照的页头和表格，加上原型 50～54 的视图栏、筛选、分组、列、批量。
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { viewListState, type SavedViewDetail } from "./saved-view-state";
import { SavedViewCreator } from "./SavedViewCreator";
import { SavedViewLink } from "./SavedViewLink";
import { SavedViewDraftActions } from "./SavedViewDraftActions";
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
  const [params, setParams] = useSearchParams();
  const id = params.get("sv");
  const choose = (viewId: string) => setParams({ sv: viewId }, { replace: true });
  const leave = () => setParams({}, { replace: true });
  if (id) return <ActiveRecordView key={id} id={id} object={object} onChoose={choose} onLeave={leave} />;
  return <ListPage key="default" object={object} onChoose={choose} />;
}

type ViewNavigation = { object: RecordObject; onChoose: (id: string) => void; onLeave?: () => void };

function ActiveRecordView({ id, object, onChoose, onLeave }: ViewNavigation & { id: string }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [discardVersion, setDiscardVersion] = useState(0);
  const [discarding, setDiscarding] = useState(false);
  const key = ["saved-views", object, "active", id];
  const selected = useQuery({
    queryKey: key,
    queryFn: () => api.get<SavedViewDetail>("/v1/views/" + encodeURIComponent(id) + "?" + new URLSearchParams({ object })),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const discard = async () => {
    setDiscarding(true);
    try {
      const fresh = await selected.refetch({ cancelRefetch: false });
      if (fresh.isSuccess) setDiscardVersion((version) => version + 1);
    } finally {
      setDiscarding(false);
    }
  };
  // A background metadata refresh is not a request to discard an unsaved draft.
  if (selected.isPending || discarding || (selected.isFetching && !selected.isFetchedAfterMount)) {
    return (
      <main className={N.r_main}>
        <p role="status">{t("records.savedViews.loading")}</p>
      </main>
    );
  }
  const view = selected.data?.data;
  if (selected.isError || !selected.isFetchedAfterMount || view?.configurationRestricted !== false || view.id !== id) {
    return (
      <main className={N.r_main}>
        <p role="status">{t("records.savedViews.restoreUnavailable")}</p>
        <Button variant="outline" onClick={onLeave}>
          {t("records.savedViews.backToList")}
        </Button>
      </main>
    );
  }
  return (
    <ListPage
      key={discardVersion}
      object={object}
      onChoose={onChoose}
      onLeave={onLeave}
      saved={{
        id,
        name: view.name,
        shareable: view.visibility === "company",
        state: viewListState(object, view.state),
        version: view.mine ? selected.data?.stateVersion : undefined,
      }}
      onDiscard={() => void discard()}
      onSaved={(result) => {
        // Do not let an older background GET replace the result just confirmed by PUT.
        void client.cancelQueries({ queryKey: key, exact: true }, { revert: false });
        client.setQueryData(key, result);
      }}
    />
  );
}

function ListPage({
  object,
  saved,
  onChoose,
  onLeave,
  onDiscard,
  onSaved,
}: ViewNavigation & {
  saved?: { id: string; name: string; state: ListState; version?: string; shareable: boolean };
  onDiscard?: () => void;
  onSaved?: (result: SavedViewDetail) => void;
}) {
  const { t } = useTranslation();
  const { state, set: setState, dirty, temporary, draftVersion, acceptSave } = useListState(object, saved);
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
          {saved?.shareable ? <SavedViewLink object={object} viewId={saved.id} /> : null}
          <SavedViewCreator object={object} state={state} />
        </div>
        {saved ? <p role="status">{t("records.savedViews.active", { name: saved.name })}</p> : null}
        {saved && temporary ? (
          <SavedViewDraftActions
            object={object}
            viewId={saved.id}
            version={saved.version ? draftVersion : undefined}
            state={state}
            onDiscard={onDiscard!}
            onSaved={(result) => {
              onSaved?.(result);
              acceptSave({ state: viewListState(object, result.data.state), version: result.stateVersion });
            }}
          />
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
