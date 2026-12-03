// Capture displayed dictionary labels at the write without turning names into business identifiers.
import { objects } from "../../../shared/objects.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import type { Trx } from "../../db/tx.ts";
import { z } from "../../http/openapi.ts";

const optionCaption = z.object({ set: z.string(), key: z.string(), label: z.string(), labels: z.record(z.string(), z.string()) });
export const OptionHistoryLabels = z.record(z.uuid(), optionCaption);
export type OptionHistoryCaptions = z.infer<typeof OptionHistoryLabels>;
export const optionHistoryKey = "__optionHistoryLabels";

function changedOptions(object: ObjectKey, changes: Record<string, unknown>) {
  const byId = new Map<string, Set<string>>();
  for (const f of objects[object].fields) {
    const pair = changes[f.key];
    if (f.type !== "option" || !f.optionSet || !Array.isArray(pair)) continue;
    for (const id of pair) {
      if (typeof id !== "string" || !id) continue;
      const sets = byId.get(id) ?? new Set<string>();
      sets.add(f.optionSet);
      byId.set(id, sets);
    }
  }
  return byId;
}

export async function captureOptionHistory(trx: Trx, object: ObjectKey, changes: Record<string, unknown>): Promise<OptionHistoryCaptions | undefined> {
  const ids = changedOptions(object, changes);
  if (!ids.size) return undefined;
  const rows = await trx
    .selectFrom("app.options")
    .select(["id", "set_key", "key", "label", "labels"])
    .where("id", "in", [...ids.keys()])
    .execute();
  const captions: OptionHistoryCaptions = {};
  for (const r of rows) if (ids.get(r.id)?.has(r.set_key)) captions[r.id] = { set: r.set_key, key: r.key, label: r.label, labels: r.labels };
  return Object.keys(captions).length ? captions : undefined;
}

export function visibleOptionHistory(object: ObjectKey, changes: Record<string, unknown>, snapshot: unknown): OptionHistoryCaptions | undefined {
  const parsed = OptionHistoryLabels.safeParse(snapshot);
  if (!parsed.success) return undefined;
  const selected: OptionHistoryCaptions = {};
  for (const [id, sets] of changedOptions(object, changes)) {
    if (!Object.hasOwn(parsed.data, id)) continue;
    const caption = parsed.data[id]!;
    if (sets.has(caption.set)) selected[id] = caption;
  }
  return Object.keys(selected).length ? selected : undefined;
}
