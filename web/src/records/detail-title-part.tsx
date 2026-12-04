import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { fieldOf, type RecordObject } from "./config";
import { useRecordMutations, type Labels, type Row } from "./data";
import { inlineEditGestures } from "./inline-gestures";

export function TitlePart({ object, row, k, labels, editable }: { object: RecordObject; row: Row; k: string; labels?: Labels; editable: boolean }) {
  const { t } = useTranslation();
  const f = fieldOf(object, k);
  const { patch } = useRecordMutations(object);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const saving = useRef(false);
  const value = String(row[k] ?? "");
  const label = t("fields." + k);
  if (f.type === "relation") {
    return (
      <span className="group/title">
        <Link to={"/" + f.relation + "/" + value} className={N.d_titleEdit}>
          {labels?.records[value] ?? "…"}
        </Link>
      </span>
    );
  }
  if (!editable) return <span className="px-2 whitespace-pre-wrap break-words">{value}</span>;
  function begin() {
    setError("");
    setDraft(value);
  }
  const end = () => {
    setDraft(undefined);
    setError("");
  };
  async function save() {
    if (saving.current || draft === undefined) return;
    const next = draft.trim();
    if (next === value) {
      end();
      return;
    }
    if (f.required && !next) {
      setError(t("common.required"));
      return;
    }
    saving.current = true;
    setError("");
    try {
      await patch.mutateAsync({ id: row.id, patch: { [k]: next || null } });
      end();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      saving.current = false;
    }
  }
  if (draft !== undefined) {
    return (
      <span className="inline-flex max-w-full min-w-0 flex-col">
        <textarea
          autoFocus
          aria-label={label}
          aria-invalid={!!error}
          rows={1}
          maxLength={500}
          value={draft}
          readOnly={patch.isPending}
          className="field-sizing-content max-w-full min-w-24 resize-none rounded-md border px-2 py-px font-heading text-xl font-semibold"
          onChange={(event) => setDraft(event.target.value.replace(/\s*\n\s*/g, " "))}
          onBlur={() => {
            void save();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            } else if (event.key === "Escape" && !saving.current) {
              event.stopPropagation();
              end();
            }
          }}
        />
        {error && (
          <span role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className="group/title">
      <span role="button" tabIndex={0} aria-label={label} data-edit-trigger="" className={N.d_titleEdit} {...inlineEditGestures(begin)}>
        <span className="whitespace-pre-wrap break-words">{value}</span>
      </span>
      <button
        type="button"
        aria-label={t("records.detail.editField", { field: label })}
        className="inline-grid size-6 place-items-center rounded-md align-middle text-muted-foreground opacity-0 hover:bg-hover focus-visible:opacity-100 pointer-coarse:opacity-100 group-focus-within/title:opacity-100 group-hover/title:opacity-100"
        onClick={begin}
      >
        <Icon name="pencil-line" className="size-3.5" />
      </button>
    </span>
  );
}
