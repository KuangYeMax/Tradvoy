// 列表 / 看板的界面状态都放在地址栏：视图模式、团队 / 我的、关键词、筛选、分组、列、页码、排序、批量。
import { boundTenantId } from "../lib/api";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ui, type RecordObject } from "./config";

export type ListState = {
  mode: "list" | "kanban";
  scope: "team" | "mine";
  q: string;
  filter: Record<string, string[]>;
  group?: string;
  cols: string[];
  page: number;
  sort?: string;
  bulk: boolean;
};

// 列配置按公司分开存（自定义字段是各公司自己的）。公司 id 在页面挂载时取定（切公司会整页重挂），之后不再读全局绑定
const colsKey = (tenant: string, o: RecordObject) => `tv.cols.${tenant}.${o}`;

function parseFilter(s: string | null): Record<string, string[]> {
  if (!s) return {};
  try {
    const v = JSON.parse(s) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([, x]) => Array.isArray(x) && x.length) as [string, string[]][]);
  } catch {
    return {};
  }
}

type VersionedListState = { state: ListState; version?: string };
type ViewDraft = VersionedListState & { edits: Partial<ListState> };

export function useListState(object: RecordObject, savedView?: VersionedListState) {
  const [sp, setSp] = useSearchParams();
  const cfg = ui[object];
  const [tenant] = useState(() => boundTenantId() ?? "-");
  const savedCols = typeof localStorage !== "undefined" ? localStorage.getItem(colsKey(tenant, object)) : null;
  const [draft, setDraft] = useState<ViewDraft>();
  const urlState: ListState = {
    mode: cfg.board && (sp.get("view") ?? cfg.defaultMode) === "kanban" ? "kanban" : "list",
    scope: sp.get("scope") === "mine" ? "mine" : "team",
    q: sp.get("q") ?? "",
    filter: parseFilter(sp.get("f")),
    group: sp.get("group") ?? undefined,
    cols: (sp.get("cols") ?? savedCols)?.split(",").filter(Boolean) ?? cfg.columns,
    page: Math.max(1, Number(sp.get("page")) || 1),
    sort: sp.get("sort") ?? undefined,
    bulk: sp.get("bulk") === "1",
  };
  const state = savedView ? { ...(draft ?? savedView).state, ...draft?.edits } : urlState;
  const set = (patch: Partial<ListState>, { rememberCols = true }: { rememberCols?: boolean } = {}) => {
    if (savedView) {
      // A view URL carries only its reference. Never write shared filter values into it.
      setDraft((previous) => ({
        ...(previous ?? savedView),
        edits: { ...previous?.edits, ...patch, page: patch.page ?? 1 },
      }));
      return;
    }
    const next = { ...state, ...patch };
    if (!("page" in patch)) next.page = 1;
    const out = new URLSearchParams();
    if (cfg.board && next.mode !== cfg.defaultMode) out.set("view", next.mode);
    if (next.scope === "mine") out.set("scope", "mine");
    if (next.q) out.set("q", next.q);
    if (Object.keys(next.filter).length) out.set("f", JSON.stringify(next.filter));
    if (next.group) out.set("group", next.group);
    if (next.page > 1) out.set("page", String(next.page));
    if (next.sort) out.set("sort", next.sort);
    if (next.bulk) out.set("bulk", "1");
    if ("cols" in patch ? !rememberCols : sp.has("cols")) out.set("cols", next.cols.join(","));
    if ("cols" in patch && rememberCols) localStorage.setItem(colsKey(tenant, object), next.cols.join(","));
    setSp(out, { replace: true });
  };
  const dirty = Boolean(state.q || Object.keys(state.filter).length || state.group || state.sort);
  const acceptSave = (rebased: VersionedListState) => {
    // A keystroke after Save belongs to the next draft, not the version already sent.
    setDraft((current) => (current === draft ? undefined : current && { ...rebased, edits: current.edits }));
  };
  const temporary = Object.keys(draft?.edits ?? {}).some((key) => key !== "page" && key !== "bulk");
  return { state, set, dirty, temporary, draftVersion: (draft ?? savedView)?.version, acceptSave };
}

/** 发给接口的筛选：数组为空的条件不发。 */
export const apiFilter = (f: Record<string, string[]>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v.length));
