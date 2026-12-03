import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { optionColors, type OptionColor } from "../../../../shared/option-color";
import { api, ApiError, boundTenantId } from "../../lib/api";
import { badgeVariant, type Variant } from "../../lib/badge";
import type { OptionItem } from "../../lib/types";
import { useToast } from "../../ui/feedback";
import { Button, Dialog } from "../../ui/primitives";

const swatches: Record<OptionColor, string> = {
  blue: "bg-blue-600",
  green: "bg-green-600",
  orange: "bg-orange-600",
  red: "bg-red-600",
  purple: "bg-purple-600",
  gray: "bg-gray-500",
};
const toneColors: Record<Variant, OptionColor> = { outline: "gray", info: "blue", success: "green", warning: "orange", destructive: "red", ai: "purple" };
const palette: (OptionColor | null)[] = [...optionColors.filter((color) => color !== "gray"), "gray", null];

function Dot({ color }: { color: OptionColor }) {
  return <span aria-hidden="true" className={"inline-block size-3 shrink-0 rounded-full " + swatches[color]} />;
}

export function OptionColorCell({ row, name, onChange }: { row: OptionItem; name: string; onChange: () => void }) {
  const { t } = useTranslation();
  const color = toneColors[badgeVariant(row)];
  if (row.builtin || row.key === "other") return <Dot color={color} />;
  const title = t("optionConfig.editColor", { name });
  return (
    <button
      type="button"
      className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md hover:bg-muted"
      aria-label={title}
      title={title}
      onClick={onChange}
    >
      <Dot color={color} />
    </button>
  );
}

export function OptionColorDialog({ row, name, onClose }: { row: OptionItem; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const toast = useToast();
  const form = useId();
  const existing = row.colorOverride ?? null;
  const [color, setColor] = useState<OptionColor | null>(existing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) onClose();
  };
  const submit = async () => {
    if (busy.current || color === existing) return;
    const company = boundTenantId();
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      await api.patch("/v1/options/" + encodeURIComponent(row.id) + "/color", { color });
      await Promise.all([client.invalidateQueries({ queryKey: ["managed-options", row.set] }), client.invalidateQueries({ queryKey: ["options"] })]);
      if (company === boundTenantId()) toast(t("optionConfig.colorSaved"));
      onClose();
    } catch (e) {
      if (company === boundTenantId() && !(e instanceof ApiError && e.code === "TENANT_SWITCHED")) {
        setError(e instanceof ApiError ? e.message : t("optionConfig.failed"));
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const defaultColor = toneColors[badgeVariant({ ...row, colorOverride: undefined })];
  return (
    <Dialog
      title={t("optionConfig.editColor", { name })}
      onClose={close}
      footer={
        <>
          <Button variant="outline" disabled={saving} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button form={form} type="submit" disabled={saving || color === existing}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form
        id={form}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={saving}>
          <legend className="mb-2 text-sm font-medium">{t("optionConfig.color")}</legend>
          <div className="flex flex-wrap gap-2">
            {palette.map((value) => {
              const label = t("optionConfig.colors." + (value ?? "default"));
              return (
                <label key={value ?? "default"} className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2 text-sm">
                  <input type="radio" name={form + "-color"} checked={color === value} onChange={() => setColor(value)} />
                  <Dot color={value ?? defaultColor} />
                  {label}
                </label>
              );
            })}
          </div>
        </fieldset>
        {error ? <p role="alert">{error}</p> : null}
      </form>
    </Dialog>
  );
}
