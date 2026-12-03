import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type HTMLAttributes } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, boundTenantId } from "../../lib/api";
import type { OptionItem } from "../../lib/types";
import { useToast } from "../../ui/feedback";

type Paging = { page: number; pageSize: number; hasMore: boolean };
type Drag = { id: string; group: string; page: number };

export function useOptionOrder(group: string, rows: OptionItem[], paging: Paging) {
  const { t } = useTranslation();
  const toast = useToast();
  const client = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [target, setTarget] = useState<string>();
  const page = paging.page;
  const canMove = (id: string, step: -1 | 1) => {
    const i = rows.findIndex((r) => r.id === id);
    return i >= 0 && (step < 0 ? i > 0 || page > 1 : i < rows.length - 1 || paging.hasMore);
  };

  async function apply(id: string, placement: "before" | "after", findAnchor: () => Promise<string | undefined>) {
    if (busy.current) return;
    const company = boundTenantId();
    busy.current = true;
    setPending(true);
    try {
      const anchorId = await findAnchor();
      if (company !== boundTenantId()) return;
      if (!anchorId) {
        await client.invalidateQueries({ queryKey: ["managed-options", group] });
        return;
      }
      const result = await api.patch<{ changed: boolean }>(`/v1/options/${encodeURIComponent(id)}/order`, { set: group, anchorId, placement });
      await Promise.all([client.invalidateQueries({ queryKey: ["managed-options", group] }), client.invalidateQueries({ queryKey: ["options"] })]);
      if (company === boundTenantId() && result.changed) toast(t("optionConfig.orderSaved"));
    } catch (e) {
      if (company === boundTenantId() && !(e instanceof ApiError && e.code === "TENANT_SWITCHED"))
        toast(e instanceof ApiError ? e.message : t("optionConfig.orderFailed"));
    } finally {
      setPending(false);
      busy.current = false;
    }
  }

  function move(row: OptionItem, step: -1 | 1) {
    if (!canMove(row.id, step)) return;
    const i = rows.findIndex((r) => r.id === row.id);
    return apply(row.id, step < 0 ? "before" : "after", async () => {
      const neighbor = rows[i + step];
      if (neighbor) return neighbor.id;
      const query = new URLSearchParams({ set: group, page: String(page + step), pageSize: String(paging.pageSize) });
      const { data } = await api.get<{ data: OptionItem[] }>("/v1/options/manage?" + query);
      return data.at(step < 0 ? -1 : 0)?.id;
    });
  }

  function endDrag() {
    drag.current = null;
    setTarget(undefined);
  }

  function rowProps(row: OptionItem): HTMLAttributes<HTMLTableRowElement> {
    const samePage = () => !busy.current && drag.current?.group === group && drag.current.page === page && drag.current.id !== row.id;
    return {
      ...(target === row.id && { className: "bg-muted" }),
      onDragOver: (e) => {
        if (!samePage()) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setTarget(row.id);
      },
      onDragLeave: (e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setTarget((id) => (id === row.id ? undefined : id));
      },
      onDrop: (e) => {
        if (!samePage() || !drag.current) return;
        e.preventDefault();
        const src = rows.findIndex((r) => r.id === drag.current?.id);
        const dest = rows.findIndex((r) => r.id === row.id);
        const { id } = drag.current;
        endDrag();
        if (src >= 0 && dest >= 0) void apply(id, src < dest ? "after" : "before", async () => row.id);
      },
    };
  }

  const handle = (row: OptionItem): HTMLAttributes<HTMLSpanElement> => ({
    draggable: !pending,
    onDragStart: (e) => {
      if (busy.current) return e.preventDefault();
      drag.current = { id: row.id, group, page };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "");
    },
    onDragEnd: endDrag,
  });

  return { pending, rowProps, handle, endDrag, canMove, move };
}
