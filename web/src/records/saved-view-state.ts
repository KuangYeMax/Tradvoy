import { ui, type RecordObject } from "./config";
import { apiFilter, type ListState } from "./state";

type ViewConfig = Pick<ListState, "mode"> & Partial<Pick<ListState, "scope" | "q" | "filter" | "sort" | "group" | "cols">>;
export type SavedViewDetail = { data: SavedView; stateVersion?: string };
export type SavedView = {
  id: string;
  name: string;
  icon: string;
  visibility: "private" | "company";
  configurationRestricted: boolean;
  mine: boolean;
  state: ViewConfig;
};

export function viewListState(object: RecordObject, source: ViewConfig): ListState {
  return {
    mode: ui[object].board ? source.mode : "list",
    scope: source.scope ?? "team",
    q: source.q ?? "",
    filter: source.filter ?? {},
    sort: source.sort,
    group: source.group,
    cols: source.cols?.length ? source.cols : ui[object].columns,
    page: 1,
    bulk: false,
  };
}

export function viewConfigForSave(object: RecordObject, source?: ListState) {
  if (!source) return { mode: ui[object].defaultMode };
  const defaults = ui[object].columns;
  const customCols = source.cols.length !== defaults.length || source.cols.some((key, i) => key !== defaults[i]);
  return {
    mode: source.mode,
    scope: source.scope,
    ...(source.q ? { q: source.q } : {}),
    filter: apiFilter(source.filter),
    sort: source.sort,
    group: source.group,
    ...(customCols ? { cols: source.cols } : {}),
  };
}
