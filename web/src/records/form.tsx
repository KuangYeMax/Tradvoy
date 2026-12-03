// 新建记录弹窗（原版：「AI 整理」和「表单录入」两个页签；AI 整理随 M4 交付）。
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ApiError } from "../lib/api";
import { useDict } from "../lib/dict";
import { useMe } from "../lib/session";
import { useToast } from "../ui/feedback";
import { Button, Dialog, Field } from "../ui/primitives";
import { fieldOf, ui, type RecordObject } from "./config";
import { useRecordMutations } from "./data";
import { Tabs } from "./header";
import { FieldInput, toApi } from "./editors";
import { reasonKeysFor, statusFieldOf } from "./status";
import type { FieldDef } from "../../../shared/objects";

export function NewRecordDialog({
  object,
  onClose,
  preset = {},
  onCreated,
}: {
  object: RecordObject;
  onClose: () => void;
  preset?: Record<string, string>;
  onCreated?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const d = useDict();
  const toast = useToast();
  const nav = useNavigate();
  const me = useMe().data;
  const { create } = useRecordMutations(object);
  const [tab, setTab] = useState<"ai" | "form">("form");
  const [vals, setVals] = useState<Record<string, string>>({ ownerId: me?.user.id ?? "", ...preset });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const statusKey = statusFieldOf(object);
  // 状态 / 阶段默认第一项（初步接触、潜在客户…）；原因不给默认值，必须自己选。
  const valueOf = (f: FieldDef) => vals[f.key] ?? (f.type === "option" && f.key === statusKey ? (d.optionsOf(f.optionSet!)[0]?.id ?? "") : "");
  // 选了流失 / 输单 / 暂停：紧跟状态字段显示对应原因（必填），暂停再加恢复日期（C-05/O-06/O-07）
  const base = ui[object].form.map((k) => fieldOf(object, k));
  const statusField = base.find((f) => f.key === statusKey);
  const { reason, extra } = reasonKeysFor(object, statusField ? d.option(valueOf(statusField))?.kind : undefined);
  const fields = base.flatMap((f) =>
    f.key === statusKey && reason ? [f, { ...fieldOf(object, reason), required: true }, ...extra.map((k) => fieldOf(object, k))] : [f],
  );

  const submit = async () => {
    const body: Record<string, unknown> = {};
    for (const f of fields) if (valueOf(f)) body[f.key] = toApi(f, valueOf(f));
    const issues: Record<string, string> = {};
    for (const f of fields)
      if (f.required && !valueOf(f)) issues[f.key] = t("common.required");
      else if (f.nonnegative && valueOf(f) && Number(valueOf(f)) < 0) issues[f.key] = t("records.newDialog.nonnegativeAmount");
    setErrors(issues);
    if (Object.keys(issues).length) return;
    try {
      const r = await create.mutateAsync(body);
      toast(t("records.newDialog.created"));
      onClose();
      if (onCreated) onCreated(r.data.id);
      else nav(`/${object}/${r.data.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.details.length) setErrors(Object.fromEntries(e.details.map((x) => [x.path.split(".").pop() ?? x.path, x.message])));
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };

  return (
    <Dialog
      title={
        <span className="flex items-center gap-3">
          {t(`objects.${object}.new`)}
          <Tabs
            label={t(`objects.${object}.new`)}
            value={tab}
            onChange={(v) => setTab(v as "ai" | "form")}
            items={[
              { value: "ai", text: t("records.newDialog.ai") },
              { value: "form", text: t("records.newDialog.form") },
            ]}
          />
        </span>
      }
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={tab === "ai" || create.isPending} onClick={submit}>
            {t("records.newDialog.create")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {tab === "ai" ? (
          <p className="text-sm text-muted-foreground">{t("records.newDialog.aiSoon")}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.key} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
                <Field label={`${d.field(f.key, object)}${f.required ? " *" : ""}`} error={errors[f.key]}>
                  <FieldInput field={f} label={d.field(f.key, object)} value={valueOf(f)} onChange={(v) => setVals({ ...vals, [f.key]: v })} />
                </Field>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
