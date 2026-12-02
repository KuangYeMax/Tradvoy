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

export function NewRecordDialog({ object, onClose, preset = {} }: { object: RecordObject; onClose: () => void; preset?: Record<string, string> }) {
  const { t } = useTranslation();
  const d = useDict();
  const toast = useToast();
  const nav = useNavigate();
  const me = useMe().data;
  const { create } = useRecordMutations(object);
  const [tab, setTab] = useState<"ai" | "form">("form");
  const [vals, setVals] = useState<Record<string, string>>({ ownerId: me?.user.id ?? "", ...preset });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fields = ui[object].form.map((k) => fieldOf(object, k));
  // 必填的状态 / 阶段默认第一项（新线索、初步接触…）。
  const valueOf = (f: (typeof fields)[number]) => vals[f.key] ?? (f.type === "option" && f.required ? (d.optionsOf(f.optionSet!)[0]?.id ?? "") : "");

  const submit = async () => {
    const body: Record<string, unknown> = {};
    for (const f of fields) if (valueOf(f)) body[f.key] = toApi(f, valueOf(f));
    const missing = fields.filter((f) => f.required && !valueOf(f));
    if (missing.length) return setErrors(Object.fromEntries(missing.map((f) => [f.key, t("common.required", { defaultValue: "必填" })])));
    try {
      const r = await create.mutateAsync(body);
      toast(t("records.newDialog.created"));
      onClose();
      nav(`/${object}/${r.data.id}`);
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
