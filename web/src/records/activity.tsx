// 「动态」页签（原版 07 快照）：顶部写评论，下面是时间线——评论卡片和字段改动记录按时间倒序。
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDict } from "../lib/dict";
import { useMe } from "../lib/session";
import { useConfirm } from "../ui/confirm";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { Button } from "../ui/primitives";
import { N } from "../ui/noco.gen";
import { fmtDateTime, useTimeZone } from "./cells";
import { fieldOf, type RecordObject } from "./config";
import { useComments, useMemberOptions, useRecordMutations, useTimeline, type TimelineEntry } from "./data";
import type { Comment } from "../lib/types";

export const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("") || "?";

function Composer({ object, id }: { object: RecordObject; id: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const me = useMe().data;
  const { comment } = useRecordMutations(object);
  const [body, setBody] = useState("");
  const send = async () => {
    if (!body.trim()) return;
    try {
      await comment.mutateAsync({ id, body: body.trim() });
      setBody("");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };
  return (
    <div className={N.d_composer}>
      <div className={N.d_composerRow}>
        <span aria-hidden="true" className={N.d_avatar}>
          {initials(me?.user.name)}
        </span>
        <div className="relative min-w-0 flex-1">
          <textarea
            data-slot="textarea"
            aria-label={t("records.detail.commentPh")}
            placeholder={t("records.detail.commentPh")}
            className={N.d_composerInput}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && send()}
          />
          {body.trim() && (
            <button
              type="button"
              data-slot="button"
              className="absolute right-1.5 bottom-1.5 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground"
              onClick={send}
              disabled={comment.isPending}
            >
              {t("records.detail.send")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type Item = { kind: "comment"; at: string; c: Comment } | { kind: "audit"; at: string; e: TimelineEntry };

function AuditLine({ object, e }: { object: RecordObject; e: TimelineEntry }) {
  const { t } = useTranslation();
  const d = useDict();
  const members = new Map((useMemberOptions().data?.data ?? []).map((m) => [m.id, m.name]));
  const show = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return t("common.none");
    const f = fieldOf(object, k);
    if (f.type === "user") return members.get(String(v)) ?? "…";
    if (f.type === "relation") return e.recordLabels?.[k]?.[String(v)] ?? t("common.none");
    if (f.type === "option" && e.optionLabels && Object.hasOwn(e.optionLabels, String(v))) return d.optionLabel(e.optionLabels[String(v)]);
    return d.value(f, v) || String(v);
  };
  if (e.action === "record.update") {
    // 原版：「更新状态 成交客户 → 流失客户 流失原因 → 业务调整」
    const parts = Object.entries(e.changes as Record<string, [unknown, unknown]>).filter(([k]) => k !== "custom");
    const arrow = (k: string, a: unknown, b: unknown) => (a === null || a === undefined || a === "" ? `→ ${show(k, b)}` : `${show(k, a)} → ${show(k, b)}`);
    return (
      <>
        {parts.map(([k, [a, b]], i) => (
          <span key={k} className="inline-flex min-w-0 shrink-0 items-center gap-1.5">
            <span className="text-muted-foreground">{i === 0 ? t("records.detail.updatedField", { field: d.field(k, object) }) : d.field(k, object)}</span>
            <span className="truncate">{arrow(k, a, b)}</span>
          </span>
        ))}
      </>
    );
  }
  if (e.action === "opportunity.contactRemoved") {
    const name = e.recordLabels?.contactId?.[String(e.changes.contactId)];
    if (name) return <span className="text-muted-foreground">{t("records.detail.contactRemovedNamed", { name })}</span>;
  }
  const key =
    {
      "record.create": "created",
      "record.delete": "deleted",
      "comment.delete": "commentDeleted",
      "opportunity.contactAdded": "contactAdded",
      "opportunity.contactRoleChanged": "contactRoleChanged",
      "opportunity.contactRemoved": "contactRemoved",
      "attachment.upload": "attachmentUploaded",
      "task.cascadeDelete": "cascadeDeleted",
      "task.detached": "linkCleared",
      "lead.linkCleared": "linkCleared",
    }[e.action] ?? null;
  return <span className="text-muted-foreground">{key ? t(`records.detail.${key}`) : e.action}</span>;
}

export function Activity({ object, id }: { object: RecordObject; id: string }) {
  const { t } = useTranslation();
  const tz = useTimeZone();
  const confirm = useConfirm();
  const me = useMe().data;
  const tl = useTimeline(object, id);
  const cm = useComments(object, id);
  const { uncomment } = useRecordMutations(object);
  // 两路各自分页，合并后只显示两路都已取到的时间段（还有下一页的那路，比它最后一条更早的先不显示），顺序才不会错
  const cutoff =
    [tl.hasMore && tl.items.at(-1)?.at, cm.hasMore && cm.items.at(-1)?.createdAt]
      .filter((x): x is string => !!x)
      .sort()
      .at(-1) ?? "";
  const items: Item[] = [
    ...cm.items.map((c) => ({ kind: "comment" as const, at: c.createdAt, c })),
    ...tl.items.filter((e) => e.action !== "comment.create").map((e) => ({ kind: "audit" as const, at: e.at, e })),
  ]
    .filter((it) => it.at >= cutoff)
    .sort((a, b) => b.at.localeCompare(a.at));
  const more = tl.hasMore || cm.hasMore;
  const loadMore = () => (tl.hasMore && tl.loadMore(), cm.hasMore && cm.loadMore());
  const del = async (c: Comment) => {
    if (await confirm({ title: t("records.detail.deleteComment"), body: c.body.slice(0, 80), confirmText: t("common.delete"), danger: true }))
      uncomment.mutate({ id, commentId: c.id });
  };
  return (
    <div>
      <Composer object={object} id={id} />
      <ol className={N.t_list}>
        {!items.length && <li className="py-6 text-center text-sm text-muted-foreground">{t("records.detail.noActivity")}</li>}
        {items.map((it, i) => (
          <li key={it.kind === "comment" ? `c${it.c.id}` : `a${it.e.id}`} className={N.t_item}>
            <div className={N.t_rail}>
              <span className={N.t_railIcon}>
                {it.kind === "comment" ? (
                  <span className={N.t_avatarSm}>{initials(it.c.authorName)}</span>
                ) : (
                  <Icon
                    name={it.e.action === "record.create" ? "circle-plus" : it.e.action === "record.delete" ? "trash-2" : "pencil"}
                    className="size-3.5 text-muted-foreground"
                  />
                )}
              </span>
              {i < items.length - 1 && <span className={N.t_railLine} />}
            </div>
            {it.kind === "comment" ? (
              <div className={N.t_commentCard}>
                <div className={N.t_line}>
                  <span className={N.t_lineText}>
                    <span className={N.t_actor}>{it.c.authorName}</span>
                    <span className="text-muted-foreground">{t("records.detail.commented")}</span>
                  </span>
                  <time dateTime={it.at} className={N.t_time}>
                    {fmtDateTime(it.at, tz)}
                  </time>
                  {it.c.createdBy === me?.user.id && (
                    <button
                      type="button"
                      aria-label={t("common.delete")}
                      title={t("common.delete")}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => del(it.c)}
                    >
                      <Icon name="trash-2" className="size-3.5" />
                    </button>
                  )}
                </div>
                <p className="pb-1 text-sm leading-relaxed break-words whitespace-pre-wrap">{it.c.body}</p>
              </div>
            ) : (
              <div className={N.t_body}>
                <div className={N.t_line}>
                  <span className={N.t_lineText}>
                    <span className={N.t_actor}>{it.e.actorName ?? t("records.detail.system")}</span>
                    <AuditLine object={object} e={it.e} />
                  </span>
                  <time dateTime={it.at} className={N.t_time}>
                    {fmtDateTime(it.at, tz)}
                  </time>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      {more && <LoadMore busy={tl.loadingMore || cm.loadingMore} onClick={loadMore} />}
    </div>
  );
}

export function LoadMore({ busy, onClick, label }: { busy: boolean; onClick: () => void; label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex justify-center py-2">
      <Button variant="outline" small disabled={busy} onClick={onClick}>
        {label ?? t("common.loadMore")}
      </Button>
    </div>
  );
}
