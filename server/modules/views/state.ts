import { z } from "../../http/openapi.ts";
import { objects } from "../../../shared/objects.ts";

export const viewObjects = ["leads", "companies", "contacts", "opportunities", "tasks"] as const;
const fieldKey = z.string().max(40);

export const ViewState = z
  .object({
    mode: z.enum(["list", "kanban"]).default("list"),
    scope: z.enum(["team", "mine"]).optional(),
    q: z.string().max(100).optional(),
    filter: z.record(fieldKey, z.array(z.string().max(100)).max(50)).optional(),
    sort: fieldKey.optional(),
    group: fieldKey.optional(),
    cols: z.array(fieldKey).max(60).optional(),
  })
  .openapi("ViewState");
type State = z.infer<typeof ViewState>;
type ViewObject = (typeof viewObjects)[number];

const layouts = new Map(viewObjects.map((object) => [object, new Map(objects[object].fields.map((f) => [f.key, f]))] as const));
const system = new Set(["createdAt", "updatedAt"]);
const groupTypes = new Set(["option", "select", "boolean", "country"]);

/** Shared settings are data, not permissions. Unknown/custom and record-reference values stay private
 * until there is an authoritative per-field/target permission check. The stored configuration is not rewritten.
 */
export function projectViewState(object: ViewObject, state: State, mine: boolean) {
  const layout = layouts.get(object)!;
  const field = (key: string) => {
    const def = layout.get(key);
    return def && !def.relation && def.type !== "user" && def.type !== "relation" ? def : undefined;
  };
  const column = (name: string) => system.has(name) || field(name) !== undefined;
  const filters = Object.entries(state.filter ?? {}).filter(([key, values]) => {
    const f = field(key);
    if (!f) return false;
    // A future field/record resolver may authorize more values. Until then a colleague receives only fixed public choices.
    if (mine) return true;
    if (f.type === "select") return values.length > 0 && values.every((value) => f.values?.includes(value));
    if (f.type === "boolean") return values.length > 0 && values.every((value) => value === "true" || value === "false");
    return false;
  });
  const projected = {
    mode: state.mode,
    scope: state.scope,
    ...(mine && state.q !== undefined && { q: state.q }),
    ...(filters.length ? { filter: Object.fromEntries(filters) } : {}),
    ...(state.sort && column(state.sort.replace(/^-/, "")) ? { sort: state.sort } : {}),
    ...(state.group && groupTypes.has(field(state.group)?.type ?? "") ? { group: state.group } : {}),
    ...(state.cols && { cols: state.cols.filter(column) }),
  };
  // 只报告是否有裁剪，不提供受限字段名或旧条件。未来 UI 不能把裁剪后的筛选当成原样应用。
  const configurationRestricted =
    (Boolean(state.q) && projected.q === undefined) ||
    Object.keys(state.filter ?? {}).length !== filters.length ||
    (state.sort !== undefined && projected.sort === undefined) ||
    (state.group !== undefined && projected.group === undefined) ||
    (state.cols?.length ?? 0) !== (projected.cols?.length ?? 0);
  return { state: projected, configurationRestricted };
}
