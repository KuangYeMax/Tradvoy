// 记录详情顶部：保留原始多行输入。短按只展开，双击/快捷键/铅笔才编辑。
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { boundTenantId } from "../lib/api";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Textarea } from "../ui/primitives";
import { useRecordMutations, type Row } from "./data";
import { inlineEditGestures } from "./inline-gestures";
import { useLocked } from "./status";

const action =
  "mt-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-hover focus-visible:opacity-100 pointer-coarse:opacity-100 group-focus-within/message:opacity-100 group-hover/message:opacity-100";

type IntroObject = "leads" | "companies" | "opportunities";

export function RecordIntroEditor({ object, row, canEdit }: { object: IntroObject; row: Row; canEdit: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const locked = useLocked(object, row);
  const editable = canEdit && !locked;
  const { patch } = useRecordMutations(object);
  const field = object === "leads" ? "message" : "description";
  const value = row[field];
  const text = typeof value === "string" ? value : "";
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [foldable, setFoldable] = useState(false);
  const body = useRef<HTMLParagraphElement>(null);
  const click = useRef<number | undefined>(undefined);
  const baseline = useRef<{ id: string; tenant: string | null; text: string } | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if ((draft !== undefined && editable) || !text) return;
    const paragraph = body.current;
    if (!paragraph || typeof ResizeObserver === "undefined") return;
    const update = () => {
      if (!expanded) setFoldable(paragraph.scrollHeight > paragraph.clientHeight + 1);
    };
    const observer = new ResizeObserver(update);
    observer.observe(paragraph);
    update();
    return () => observer.disconnect();
  }, [draft, editable, expanded, text]);
  useEffect(() => () => window.clearTimeout(click.current), []);

  if (!editable && !text.trim()) return null;

  function close() {
    baseline.current = null;
    setError("");
    setDraft(undefined);
  }
  function begin() {
    window.clearTimeout(click.current);
    baseline.current = { id: row.id, tenant: boundTenantId(), text };
    setError("");
    setDraft(text);
  }
  async function save() {
    const start = baseline.current;
    if (!start || draft === undefined || sending.current) return;
    if (!editable || start.id !== row.id || start.tenant !== boundTenantId() || start.text === draft) {
      close();
      return;
    }
    sending.current = true;
    setError("");
    try {
      await patch.mutateAsync({ id: start.id, patch: { [field]: draft || null } });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
    }
  }

  const label = t("fields." + field);
  if (draft !== undefined && editable)
    return (
      <div className="min-w-0 space-y-1">
        <Textarea
          autoFocus
          rows={4}
          className="min-h-16!"
          maxLength={20000}
          aria-label={label}
          aria-invalid={!!error}
          readOnly={patch.isPending}
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !sending.current) {
              e.stopPropagation();
              close();
            }
          }}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    );

  return (
    <div className="group/message flex min-w-0 items-start gap-1">
      <div
        role={editable ? "button" : undefined}
        tabIndex={editable ? 0 : undefined}
        aria-label={editable ? label : undefined}
        data-edit-trigger={editable ? "" : undefined}
        className={editable ? N.d_editTrigger + " min-w-0 flex-1" : "min-w-0 flex-1 text-sm"}
        onDoubleClick={editable ? () => inlineEditGestures(begin).onDoubleClick() : undefined}
        onKeyDown={editable ? (event) => inlineEditGestures(begin).onKeyDown(event) : undefined}
      >
        {text ? (
          <p
            ref={body}
            className={"whitespace-pre-wrap break-words leading-relaxed " + (expanded ? "" : "line-clamp-5")}
            onDoubleClick={() => window.clearTimeout(click.current)}
            onClick={(e) => {
              if (!(expanded || foldable) || e.detail > 1 || window.getSelection()?.isCollapsed === false) return;
              window.clearTimeout(click.current);
              click.current = window.setTimeout(() => setExpanded((v) => !v), 220);
            }}
          >
            <strong>{label}</strong>：{text}
          </p>
        ) : (
          <span className="text-muted-foreground">{t("records.detail.fill", { field: label })}</span>
        )}
      </div>
      {editable && (
        <button type="button" aria-label={t("records.detail.editField", { field: label })} className={action} onClick={begin}>
          <Icon name="pencil-line" className="size-3.5" />
        </button>
      )}
      {text && (
        <button
          type="button"
          aria-label={t("records.detail.copyIntro", { field: label })}
          className={action}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              toast(t("common.copied"));
            } catch {
              toast(t("records.detail.copyIntroFailed"), "error");
            }
          }}
        >
          <Icon name="copy" className="size-3.5" />
        </button>
      )}
    </div>
  );
}
