import { useTranslation } from "react-i18next";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";

export type LinkPreview = { href: string; raw: string; shown: string };
export function linkPreview(field: string, value: unknown): LinkPreview | undefined {
  if ((field !== "website" && field !== "linkedin") || typeof value !== "string") return;
  const raw = value.trim();
  if (!raw || /\s/.test(raw)) return;
  const scheme = /^https?:\/\//i.test(raw);
  if (!scheme && !/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(raw)) return;
  try {
    const url = new URL(scheme ? raw : "https://" + raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    const host = url.host.replace(/^www\./i, "");
    let path = field === "linkedin" ? url.pathname.replace(/\/+$/, "") : "";
    try {
      path = decodeURIComponent(path);
    } catch {
      // 地址可以打开，只保留原本的转义显示。
    }
    return { raw, href: url.href, shown: host + path };
  } catch {
    return undefined;
  }
}

export function DetailLink({ link, label }: { link: LinkPreview; label: string }) {
  const { t } = useTranslation();
  return (
    <a
      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-sm text-foreground hover:bg-hover"
      href={link.href}
      aria-label={t("records.detail.openFieldLink", { field: label })}
      title={link.raw}
      target="_blank"
      rel="noopener noreferrer"
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="truncate">{link.shown}</span>
      <Icon name="external-link" className="size-3.5 shrink-0" />
    </a>
  );
}

export function CopyDetailLink({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <button
      type="button"
      className="mt-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-hover focus-visible:opacity-100 pointer-coarse:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
      aria-label={t("records.detail.copyFieldLink", { field: label })}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast(t("common.copied"));
        } catch {
          toast(t("records.detail.copyFieldLinkFailed"), "error");
        }
      }}
    >
      <Icon name="copy" className="size-3.5" />
    </button>
  );
}
