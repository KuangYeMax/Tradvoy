// 改状态 / 阶段（详情、看板拖动、批量共用）：要原因的状态先弹框选原因（暂停还可填恢复日期），「已转化」不能直接选。
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { objects } from "../../../shared/objects";
import { STATUS_REASONS } from "../../../shared/status";
import { useDict } from "../lib/dict";
import { useToast } from "../ui/feedback";
import { Button, Dialog, Field, Input } from "../ui/primitives";
import { Select } from "../ui/select";
import { fieldOf, type RecordObject } from "./config";

type Patch = Record<string, unknown>;
type Ask = { to: string; reasonKey: string; resolve: (p: Patch | null) => void };

export const statusFieldOf = (object: RecordObject) => objects[object].statusField;

/** 选了某个状态 / 阶段后要一起填的字段键：原因（必填），暂停再加恢复日期（选填）。 */
export function reasonKeysFor(object: RecordObject, kind: string | undefined): { reason?: string; extra: string[] } {
  const reason = STATUS_REASONS[object]?.[kind ?? ""];
  return { reason, extra: reason === "pauseReasonId" ? ["resumeAt"] : [] };
}

/** 已转化的线索只读（服务端同样拒绝）。 */
export function useLocked(object: RecordObject, row: Record<string, unknown>): boolean {
  const d = useDict();
  return object === "leads" && (Boolean(row.convertedAt) || d.option(row.statusId)?.kind === "converted");
}

function ReasonDialog({ object, ask, onDone }: { object: RecordObject; ask: Ask; onDone: (p: Patch | null) => void }) {
  const { t } = useTranslation();
  const d = useDict();
  const [reason, setReason] = useState("");
  const [resumeAt, setResumeAt] = useState("");
  const paused = ask.reasonKey === "pauseReasonId";
  const reasons = d.optionsOf(fieldOf(object, ask.reasonKey).optionSet!).map((o) => [o.id, d.optionLabel(o)] as [string, string]);
  const reasonLabel = d.field(ask.reasonKey, object);
  return (
    <Dialog
      title={t("records.statusChange.title", { to: d.optionLabel(d.option(ask.to)) })}
      width={440}
      onClose={() => onDone(null)}
      footer={
        <>
          <Button variant="cancel" onClick={() => onDone(null)}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!reason}
            onClick={() => onDone({ [statusFieldOf(object)!]: ask.to, [ask.reasonKey]: reason, ...(paused && resumeAt ? { resumeAt } : {}) })}
          >
            {t("common.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={reasonLabel}>
          <Select
            aria-label={reasonLabel}
            value={reason || null}
            options={reasons}
            placeholder={t("records.statusChange.needReason", { field: reasonLabel })}
            onValueChange={setReason}
          />
        </Field>
        {paused && (
          <Field label={d.field("resumeAt", object)} hint={t("records.statusChange.resumeHint")}>
            <Input type="date" aria-label={d.field("resumeAt", object)} value={resumeAt} onChange={(e) => setResumeAt(e.target.value)} />
          </Field>
        )}
      </div>
    </Dialog>
  );
}

/**
 * request(to) 给出要提交的改动（状态 + 必要的原因），取消或不允许时给 null。
 * 调用方把 node 渲染出来（弹框挂在这里）。
 */
export function useStatusChange(object: RecordObject): { request: (to: string) => Promise<Patch | null>; node: ReactNode } {
  const { t } = useTranslation();
  const d = useDict();
  const toast = useToast();
  const [ask, setAsk] = useState<Ask>();
  const key = statusFieldOf(object);
  const request = (to: string): Promise<Patch | null> => {
    const kind = d.option(to)?.kind ?? "";
    if (object === "leads" && kind === "converted") {
      toast(t("records.statusChange.converted"), "error");
      return Promise.resolve(null);
    }
    const reasonKey = reasonKeysFor(object, kind).reason;
    if (!key || !reasonKey) return Promise.resolve(key ? { [key]: to } : null);
    return new Promise((resolve) => setAsk({ to, reasonKey, resolve }));
  };
  const node = ask && (
    <ReasonDialog
      object={object}
      ask={ask}
      onDone={(p) => {
        ask.resolve(p);
        setAsk(undefined);
      }}
    />
  );
  return { request, node };
}
