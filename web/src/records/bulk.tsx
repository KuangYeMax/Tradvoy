// 批量操作条（原型 54）：已选 N 条 · 改负责人 · 改状态 · 删除 · 退出。全部成功或全部不改（服务端一个事务）。
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDict } from "../lib/dict";
import { useConfirm } from "../ui/confirm";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { Popover } from "../ui/popover";
import { fieldOf, ui, type RecordObject } from "./config";
import { useRecordMutations } from "./data";
import { useFieldChoices } from "./editors";
import { useStatusChange } from "./status";

function PickMenu({
  object,
  fieldKey,
  icon,
  label,
  onPick,
}: {
  object: RecordObject;
  fieldKey: string;
  icon: string;
  label: string;
  onPick: (v: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const choices = useFieldChoices(fieldOf(object, fieldKey)) ?? [];
  return (
    <>
      <button ref={ref} type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={icon} />
        {label}
      </button>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} align="start">
        <div className="max-h-72 overflow-y-auto" style={{ minWidth: 200 }}>
          {choices.map(([v, l]) => (
            <div key={v} role="menuitem" tabIndex={0} className="tv-menu-item" onClick={() => (setOpen(false), onPick(v))}>
              {l}
            </div>
          ))}
        </div>
      </Popover>
    </>
  );
}

export function BulkBar({ object, ids, onDone, onExit }: { object: RecordObject; ids: string[]; onDone: () => void; onExit: () => void }) {
  const { t } = useTranslation();
  const d = useDict();
  const toast = useToast();
  const confirm = useConfirm();
  const { bulk } = useRecordMutations(object);
  const statusKey = ui[object].board;
  const status = useStatusChange(object);
  const run = async (action: "update" | "delete", patch?: Record<string, unknown>) => {
    if (!ids.length) return;
    try {
      const r = await bulk.mutateAsync({ ids, action, patch });
      toast(t("records.bulkBar.done", { n: r.count }));
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };
  const changeStatus = async (to: string) => {
    const body = await status.request(to);
    if (!body) return;
    if (
      object === "opportunities" &&
      !(await confirm({
        title: t("records.bulkBar.confirmStageTitle"),
        body: t("records.bulkBar.confirmStage", { n: ids.length, stage: d.optionLabel(d.option(to)) }),
      }))
    )
      return;
    await run("update", body);
  };
  const del = async () => {
    const ok = await confirm({
      title: t("records.bulkBar.delete"),
      body: t("records.bulkBar.confirmDelete", { n: ids.length, object: t(`objects.${object}.one`) }),
      confirmText: t("common.delete"),
      danger: true,
    });
    if (ok) await run("delete");
  };
  return (
    <div className="tv-bulk" role="toolbar" aria-label={t("records.bulk")}>
      <span className="px-2 text-sm tabular-nums">{t("records.bulkBar.selected", { n: ids.length })}</span>
      <span className="sep" />
      <PickMenu object={object} fieldKey="ownerId" icon="user-pen" label={t("records.bulkBar.assign")} onPick={(v) => run("update", { ownerId: v })} />
      {statusKey && (
        <PickMenu
          object={object}
          fieldKey={statusKey}
          icon="circle-dot"
          label={t("records.bulkBar.setStatus", { field: d.field(statusKey) })}
          onPick={(v) => void changeStatus(v)}
        />
      )}
      <button type="button" onClick={del}>
        <Icon name="trash-2" />
        {t("records.bulkBar.delete")}
      </button>
      <span className="sep" />
      <button type="button" aria-label={t("records.bulkBar.exit")} title={t("records.bulkBar.exit")} onClick={onExit}>
        <Icon name="x" />
      </button>
      {status.node}
    </div>
  );
}
