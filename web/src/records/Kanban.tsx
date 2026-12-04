// 看板（原版 04 / 12 快照）：每列一个状态 / 阶段，列头是选项徽标和条数（商机加金额合计），卡片可拖到别的列。
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { badgeVariant } from "../lib/badge";
import { useDict } from "../lib/dict";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Badge } from "../ui/primitives";
import { fmtDateTime, money, recordTitle, useTimeZone } from "./cells";
import { fieldOf, ui, type RecordObject } from "./config";
import { LoadMore } from "./activity";
import { useInfiniteList, useRecordMutations, type Group, type Labels, type ListParams, type Row } from "./data";
import { ApiError } from "../lib/api";
import { useStatusChange } from "./status";
import type { LeadBoardCard, LeadBoardData } from "./lead-board";

const COLUMN_SIZE = 50;

function Card({ object, row, labels, onDragStart }: { object: RecordObject; row: Row | LeadBoardCard; labels?: Labels; onDragStart: () => void }) {
  const tz = useTimeZone();
  const nav = useNavigate();
  const title = recordTitle(object, row, labels);
  return (
    <div
      data-slot="card"
      data-size="default"
      className={N.k_card}
      draggable
      onClick={() => nav(`/${object}/${row.id}`)}
      onDragStart={(e) => (e.dataTransfer.setData("text/plain", row.id), onDragStart())}
    >
      <div data-slot="card-content" className={N.k_cardContent}>
        <Link className={N.k_cardLink} title={title} to={`/${object}/${row.id}`} onClick={(e) => e.stopPropagation()}>
          {title}
        </Link>
        <div className={N.k_cardMeta}>
          <p className={N.k_cardMetaRow}>
            <Icon name="user-round" className="size-3.5 shrink-0" />
            <span className="truncate">{labels?.users[row.ownerId] ?? ""}</span>
          </p>
          <p className={N.k_cardMetaNum}>
            <Icon name="calendar-clock" className="size-3.5 shrink-0" />
            {fmtDateTime(row.updatedAt, tz)}
          </p>
        </div>
      </div>
    </div>
  );
}

function Column({
  object,
  optionId,
  group,
  initial,
  initialLoading,
  params,
  dragging,
  onDrop,
  onDragStart,
}: {
  object: RecordObject;
  optionId: string;
  group?: Group;
  initial?: LeadBoardData;
  initialLoading?: boolean;
  params: ListParams;
  dragging: boolean;
  onDrop: (id: string) => void;
  onDragStart: () => void;
}) {
  const d = useDict();
  const { t } = useTranslation();
  const board = ui[object].board!;
  const [over, setOver] = useState(false);
  // 筛选里选了状态 / 阶段的：不在所选里的列不取卡片（和列头计数同一套筛选）
  const sel = params.filter?.[board];
  const inFilter = sel === undefined || sel === null || (Array.isArray(sel) ? sel.length === 0 || sel.includes(optionId) : sel === optionId);
  const [expanded, setExpanded] = useState(false);
  const seed = initial?.columns.find((column) => column.id === optionId);
  const pageSize = initial?.pageSize ?? COLUMN_SIZE;
  const queryParams = { ...params, filter: { ...params.filter, [board]: optionId }, pageSize, sort: "-updatedAt" };
  const list = useInfiniteList(object, queryParams, inFilter && !initialLoading && (!initial || expanded), initial ? 2 : 1);
  const o = d.option(optionId);
  const first = seed?.cards ?? [];
  const firstIds = new Set(first.map((row) => row.id));
  const rows = inFilter ? (initial ? [...first, ...list.rows.filter((row) => !firstIds.has(row.id))] : list.rows) : [];
  const labels = initial ? { ...list.labels, users: { ...initial.users, ...list.labels.users } } : list.labels;
  const count = initial ? (seed?.count ?? 0) : (group?.count ?? (inFilter ? (list.total ?? rows.length) : 0));
  const hasMore = initial && (!expanded || list.isLoading) ? count > first.length : list.hasMore;
  const loadMore = () => {
    if (initial && !expanded) setExpanded(true);
    else list.loadMore();
  };
  const denied = list.error instanceof ApiError && [401, 403].includes(list.error.status);
  return (
    <section
      className={`${N.k_column} ${over && dragging ? "ring-2 ring-primary/40" : ""}`}
      aria-label={d.optionLabel(o)}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/plain");
        if (id && !rows.some((r) => r.id === id)) onDrop(id);
      }}
    >
      <div className={N.k_columnHead}>
        <Badge variant={badgeVariant(o)}>{d.optionLabel(o)}</Badge>
        <span
          className={N.k_columnCount}
          title={
            group?.amounts?.length
              ? `${t("records.kanban.total")} ${group.amounts.map((a) => money(a.amount, a.currency ?? undefined)).join(" · ")}`
              : undefined
          }
        >
          {count}
        </span>
      </div>
      <div className={N.k_columnBody}>
        {rows.map((r) => (
          <Card key={r.id} object={object} row={r} labels={labels} onDragStart={onDragStart} />
        ))}
        {inFilter && (initialLoading || list.isLoading) ? (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">
            {t("common.loading")}
          </p>
        ) : inFilter && list.error ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            <p role="alert">{t(denied ? "records.kanban.denied" : "records.kanban.loadError")}</p>
            {!denied && (
              <button className="underline" type="button" onClick={list.retry}>
                {t("records.kanban.retry")}
              </button>
            )}
          </div>
        ) : !rows.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("records.kanban.empty")}</p>
        ) : null}
        {inFilter && hasMore && !list.error && (
          <LoadMore
            busy={list.loadingMore || (expanded && list.isLoading)}
            onClick={loadMore}
            label={t("records.kanban.more", { n: Math.max(0, count - rows.length) })}
          />
        )}
      </div>
    </section>
  );
}

export function Kanban({
  object,
  params,
  groups,
  initial,
  initialLoading,
}: {
  object: RecordObject;
  params: ListParams;
  groups?: Group[];
  initial?: LeadBoardData;
  initialLoading?: boolean;
}) {
  const d = useDict();
  const { t } = useTranslation();
  const toast = useToast();
  const board = ui[object].board!;
  const { patch } = useRecordMutations(object);
  const status = useStatusChange(object);
  const [dragging, setDragging] = useState(false);
  const field = fieldOf(object, board);
  const columns = d.optionsOf(field.optionSet!);
  const move = async (id: string, to: string) => {
    setDragging(false);
    const body = await status.request(to);
    if (!body) return;
    try {
      await patch.mutateAsync({ id, patch: body });
      toast(t("records.kanban.moved", { to: d.optionLabel(d.option(to)) }));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };
  return (
    <div className={N.k_board} onDragEnd={() => setDragging(false)}>
      {columns.map((o) => (
        <Column
          key={o.id}
          object={object}
          optionId={o.id}
          group={groups?.find((g) => g.value === o.id)}
          initial={initial}
          initialLoading={initialLoading}
          params={params}
          dragging={dragging}
          onDrop={(id) => move(id, o.id)}
          onDragStart={() => setDragging(true)}
        />
      ))}
      {status.node}
    </div>
  );
}
