import { ui, type RecordObject } from "./config";
import type { ListState } from "./state";

type ViewConfig = Pick<ListState, "mode"> & Partial<Pick<ListState, "scope" | "q" | "filter" | "sort" | "group" | "cols">>;
export type SavedView = { id: string; name: string; icon: string; configurationRestricted: boolean; mine: boolean; state: ViewConfig };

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
