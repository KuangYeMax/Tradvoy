import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { useToast } from "../ui/feedback";
import { Popover } from "../ui/popover";
import { Button } from "../ui/primitives";
import { ui, type RecordObject } from "./config";
import { SavedViewManageDialog, type SavedViewAction } from "./SavedViewManageDialog";
import type { ListState } from "./state";

type ViewConfig = Pick<ListState, "mode"> & Partial<Pick<ListState, "scope" | "q" | "filter" | "sort" | "group" | "cols">>;
type SavedView = { id: string; name: string; configurationRestricted: boolean; mine: boolean; state: ViewConfig };
type ViewPage = { data: SavedView[]; meta: { hasMore: boolean } };

export function SavedViewPicker({ object, onApply }: { object: RecordObject; onApply: (patch: Partial<ListState>) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState<SavedViewAction>();
  const alive = useRef(false);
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
    setAction({ kind, id: view.id, name: view.name });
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
          {query.data?.data.map((view) => (
            <div key={view.id} className="flex flex-wrap items-center gap-2">
              <Button variant="outline" small disabled={checking} onClick={() => void select(view)}>
                {view.name}
                {view.configurationRestricted !== false ? " · " + message("restrictedTag") : ""}
              </Button>
              {view.mine === true && !query.isError ? (
                <>
                  <Button
                    variant="outline"
                    small
                    disabled={checking}
                    aria-label={t("records.savedViewManage.renameNamed", { name: view.name })}
                    onClick={() => startManage("rename", view)}
                  >
                    {t("records.savedViewManage.rename")}
                  </Button>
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
          ))}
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
