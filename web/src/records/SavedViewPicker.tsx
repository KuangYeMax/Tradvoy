import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { Icon } from "../ui/icons";
import { useToast } from "../ui/feedback";
import { Popover } from "../ui/popover";
import { Button, IconButton } from "../ui/primitives";
import { ui, type RecordObject } from "./config";
import { SavedViewManageDialog, type SavedViewAction } from "./SavedViewManageDialog";
import { savedViewIcon } from "./saved-view-icons";
import type { ListState } from "./state";

type ViewConfig = Pick<ListState, "mode"> & Partial<Pick<ListState, "scope" | "q" | "filter" | "sort" | "group" | "cols">>;
type SavedView = { id: string; name: string; icon: string; configurationRestricted: boolean; mine: boolean; state: ViewConfig };
type ViewPage = { data: SavedView[]; meta: { hasMore: boolean } };
const ownIds = (views: SavedView[]) => views.filter((view) => view.mine === true).map((view) => view.id);

export function SavedViewPicker({ object, onApply }: { object: RecordObject; onApply: (patch: Partial<ListState>) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const client = useQueryClient();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState<SavedViewAction>();
  const alive = useRef(false);
  const dragId = useRef<string | null>(null);
  const savingOrder = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const query = useQuery({
    queryKey: ["saved-views", object, page],
    queryFn: () => api.get<ViewPage>("/v1/views?" + new URLSearchParams({ object, page: String(page) })),
    enabled: open,
    staleTime: 0,
  });
  const message = (key: string) => t("records.savedViews." + key);
  const ids = ownIds(query.data?.data ?? []);
  const move = async (id: string, to: string) => {
    const from = ids.indexOf(id);
    const target = ids.indexOf(to);
    if (checking || savingOrder.current || query.isError || from < 0 || target < 0 || from === target) return;
    savingOrder.current = true;
    setChecking(true);
    setNotice("");
    let saved = false;
    try {
      const current = (await query.refetch({ throwOnError: true })).data;
      if (!alive.current) return;
      const currentIds = ownIds(current?.data ?? []);
      if (currentIds.length !== ids.length || !currentIds.every((value, i) => value === ids[i])) {
        setNotice(message("orderChanged"));
        return;
      }
      const next = ids.slice();
      next.splice(from, 1);
      next.splice(target, 0, id);
      await api.post("/v1/views/reorder", { object, ids: next });
      saved = true;
      // Other cached pages may show a different order after someone edits a view.
      await client.invalidateQueries({ queryKey: ["saved-views", object], refetchType: "none" });
      if (!alive.current) return;
      await query.refetch({ throwOnError: true });
      if (alive.current) setNotice(message("orderSaved"));
    } catch {
      if (alive.current) setNotice(message(saved ? "orderReadError" : "orderError"));
    } finally {
      savingOrder.current = false;
      if (alive.current) setChecking(false);
    }
  };
  const select = async (view: SavedView) => {
    if (view.configurationRestricted !== false) {
      setNotice(message("restricted"));
      return;
    }
    setChecking(true);
    setNotice("");
    try {
      // Check again at act time; a stale shared tab may have just become private or restricted.
      const pageNow = (await query.refetch({ throwOnError: true })).data;
      if (!alive.current) return;
      const latest = pageNow?.data.find((item) => item.id === view.id);
      if (latest?.configurationRestricted !== false) {
        setNotice(message(latest ? "restricted" : "changed"));
        return;
      }
      const state = latest.state;
      onApply({
        mode: ui[object].board ? state.mode : "list",
        scope: state.scope ?? "team",
        q: state.q ?? "",
        filter: state.filter ?? {},
        sort: state.sort,
        group: state.group,
        cols: state.cols?.length ? state.cols : ui[object].columns,
        page: 1,
        bulk: false,
      });
      setOpen(false);
    } catch (error) {
      if (!alive.current) return;
      setNotice(message("changed"));
      if (error instanceof ApiError && error.status >= 500) toast(message("error"), "error");
    } finally {
      if (alive.current) setChecking(false);
    }
  };
  const startManage = (kind: SavedViewAction["kind"], view: SavedView) => {
    if (view.mine !== true || query.isError || checking) return;
    setOpen(false);
    setAction(kind === "icon" ? { kind, id: view.id, name: view.name, icon: view.icon } : { kind, id: view.id, name: view.name });
  };
  return (
    <div ref={anchor}>
      <Button
        variant="outline"
        small
        disabled={checking}
        aria-expanded={open}
        onClick={() => {
          setPage(1);
          setNotice("");
          setOpen(!open);
        }}
      >
        {message("label")}
      </Button>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => {
          if (!checking) setOpen(false);
        }}
        align="start"
        className="tv-pop"
      >
        <div className="grid gap-2 p-3">
          {query.isPending ? <p role="status">{message("loading")}</p> : null}
          {query.isError ? <p role="status">{message("error")}</p> : null}
          {query.data?.data.length === 0 ? <p>{message("empty")}</p> : null}
          {query.data?.data.map((view) => {
            const index = ids.indexOf(view.id);
            const canMove = index >= 0 && ids.length > 1 && !query.isError && !checking;
            return (
              <div
                key={view.id}
                className="flex flex-wrap items-center gap-2"
                onDragOver={(event) => {
                  if (canMove && dragId.current && dragId.current !== view.id) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={(event) => {
                  const from = dragId.current;
                  dragId.current = null;
                  if (!canMove || !from) return;
                  event.preventDefault();
                  void move(from, view.id);
                }}
              >
                <Button variant="outline" small disabled={checking} onClick={() => void select(view)}>
                  <Icon name={savedViewIcon(view.icon)} />
                  {view.name}
                  {view.configurationRestricted !== false ? " · " + message("restrictedTag") : ""}
                </Button>
                {view.mine === true && !query.isError ? (
                  <>
                    {ids.length > 1 ? (
                      <>
                        <span
                          aria-hidden="true"
                          title={message("drag")}
                          className={canMove ? "cursor-grab" : undefined}
                          draggable={canMove}
                          data-view-drag={view.id}
                          onDragStart={(event) => {
                            dragId.current = view.id;
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", "");
                          }}
                          onDragEnd={() => {
                            dragId.current = null;
                          }}
                        >
                          ⋮⋮
                        </span>
                        <IconButton
                          icon="arrow-up"
                          label={t("records.savedViews.moveUp", { name: view.name })}
                          disabled={!canMove || index <= 0}
                          onClick={() => void move(view.id, ids[index - 1]!)}
                        />
                        <IconButton
                          icon="arrow-down"
                          label={t("records.savedViews.moveDown", { name: view.name })}
                          disabled={!canMove || index >= ids.length - 1}
                          onClick={() => void move(view.id, ids[index + 1]!)}
                        />
                      </>
                    ) : null}
                    <Button
                      variant="outline"
                      small
                      disabled={checking}
                      aria-label={t("records.savedViewManage.renameNamed", { name: view.name })}
                      onClick={() => startManage("rename", view)}
                    >
                      {t("records.savedViewManage.rename")}
                    </Button>
                    <IconButton
                      icon="palette"
                      label={t("records.savedViewManage.changeIconNamed", { name: view.name })}
                      disabled={checking}
                      onClick={() => startManage("icon", view)}
                    />
                    <Button
                      variant="outline"
                      small
                      disabled={checking}
                      aria-label={t("records.savedViewManage.removeNamed", { name: view.name })}
                      onClick={() => startManage("remove", view)}
                    >
                      {t("records.savedViewManage.remove")}
                    </Button>
                  </>
                ) : null}
              </div>
            );
          })}
          {notice ? <p role="status">{notice}</p> : null}
          {page > 1 || query.data?.meta.hasMore ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                small
                disabled={page === 1 || checking}
                onClick={() => {
                  setNotice("");
                  setPage(page - 1);
                }}
              >
                {message("previous")}
              </Button>
              <Button
                variant="outline"
                small
                disabled={!query.data?.meta.hasMore || checking}
                onClick={() => {
                  setNotice("");
                  setPage(page + 1);
                }}
              >
                {message("next")}
              </Button>
            </div>
          ) : null}
        </div>
      </Popover>
      {action ? <SavedViewManageDialog object={object} action={action} onClose={() => setAction(undefined)} /> : null}
    </div>
  );
}
