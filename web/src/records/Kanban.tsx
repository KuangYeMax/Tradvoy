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
import { useList, useRecordMutations, type Group, type Labels, type ListParams, type Row } from "./data";

const COLUMN_SIZE = 50;

function Card({ object, row, labels, onDragStart }: { object: RecordObject; row: Row; labels?: Labels; onDragStart: () => void }) {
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
  params,
  dragging,
  onDrop,
  onDragStart,
}: {
  object: RecordObject;
  optionId: string;
  group?: Group;
  params: ListParams;
  dragging: boolean;
  onDrop: (id: string) => void;
  onDragStart: () => void;
}) {
  const d = useDict();
  const { t } = useTranslation();
  const board = ui[object].board!;
  const [over, setOver] = useState(false);
  const list = useList(object, { ...params, filter: { ...params.filter, [board]: optionId }, pageSize: COLUMN_SIZE, sort: "-updatedAt" });
  const o = d.option(optionId);
  const rows = list.data?.data ?? [];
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
          {group?.count ?? rows.length}
        </span>
      </div>
      <div className={N.k_columnBody}>
        {rows.map((r) => (
          <Card key={r.id} object={object} row={r} labels={list.data?.labels} onDragStart={onDragStart} />
        ))}
        {!list.isLoading && !rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("records.kanban.empty")}</p>}
        {(group?.count ?? 0) > rows.length && (
          <p className="py-2 text-center text-xs text-muted-foreground">{t("records.kanban.more", { n: (group?.count ?? 0) - rows.length })}</p>
        )}
      </div>
    </section>
  );
}

export function Kanban({ object, params, groups }: { object: RecordObject; params: ListParams; groups?: Group[] }) {
  const d = useDict();
  const { t } = useTranslation();
  const toast = useToast();
  const board = ui[object].board!;
  const { patch } = useRecordMutations(object);
  const [dragging, setDragging] = useState(false);
  const field = fieldOf(object, board);
  const columns = d.optionsOf(field.optionSet!);
  const move = async (id: string, to: string) => {
    setDragging(false);
    try {
      await patch.mutateAsync({ id, patch: { [board]: to } });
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
          params={params}
          dragging={dragging}
          onDrop={(id) => move(id, o.id)}
          onDragStart={() => setDragging(true)}
        />
      ))}
    </div>
  );
}
