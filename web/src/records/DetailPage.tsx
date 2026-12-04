// 记录详情（原版 07 / 09 / 11 / 13 快照）：左边标题、正文、页签（动态 / 任务 / 邮件 / WhatsApp / 关联记录 / 附件），右边信息卡片。
import { ApiError } from "../lib/api";
import { Placeholder } from "../pages/Placeholder";
import { usePage } from "../shell/AppShell";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { useConfirm } from "../ui/confirm";
import { useToast } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Popover } from "../ui/popover";
import { Activity, LoadMore } from "./activity";
import { FieldRow, InfoCard } from "./aside";
import { AddressRow } from "./address-editor";
import { fieldOf, isRecordObject, milestoneOfTab, ui, type RecordObject } from "./config";
import { useInfiniteList, useList, useRecord, useRecordMutations, type Labels, type Row } from "./data";
import { OpportunityContacts } from "./OpportunityContacts";
import { LeadConvertForm } from "./lead-convert-form";
import { RecordTable } from "./table";

const TAB_ICON: Record<string, string> = {
  activity: "history",
  tasks: "square-check-big",
  mail: "mail",
  whatsapp: "message-circle",
  attachments: "paperclip",
  contacts: "users",
  opportunities: "handshake",
};

export function RecordDetailRoute() {
  const { object, id } = useParams();
  if (!isRecordObject(object) || !id) return <Placeholder />;
  return <RecordDetailScreen key={id} object={object} id={id} />;
}

function RecordDetailScreen({ object, id }: { object: RecordObject; id: string }) {
  const { t } = useTranslation();
  usePage([{ label: t(`objects.${object}.title`), to: `/${object}` }]);
  return <DetailPage object={object} id={id} />;
}

function TitlePart({ object, row, k, labels }: { object: RecordObject; row: Row; k: string; labels?: Labels }) {
  const { t } = useTranslation();
  const f = fieldOf(object, k);
  const { patch } = useRecordMutations(object);
  const [editing, setEditing] = useState(false);
  const value = String(row[k] ?? "");
  if (f.type === "relation")
    return (
      <span className="group/title">
        <Link to={`/${f.relation}/${value}`} className={N.d_titleEdit}>
          {labels?.records[value] ?? "…"}
        </Link>
      </span>
    );
  if (editing)
    return (
      <input
        autoFocus
        aria-label={t(`fields.${k}`)}
        defaultValue={value}
        className="rounded-md border px-2 py-px font-heading text-xl font-semibold"
        onBlur={(e) => {
          setEditing(false);
          if (e.target.value.trim() && e.target.value !== value) patch.mutate({ id: row.id, patch: { [k]: e.target.value.trim() } });
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  return (
    <span className="group/title">
      <span
        role="button"
        tabIndex={0}
        aria-label={t(`fields.${k}`)}
        data-edit-trigger=""
        className={N.d_titleEdit}
        onClick={() => setEditing(true)}
        onKeyDown={(e) => e.key === "Enter" && setEditing(true)}
      >
        <span className="whitespace-pre-wrap break-words">{value}</span>
      </span>
    </span>
  );
}

function MoreMenu({ object, row, onClose, locked }: { object: RecordObject; row: Row; onClose?: () => void; locked?: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { remove } = useRecordMutations(object);
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const del = async () => {
    setOpen(false);
    const one = t(`objects.${object}.one`);
    if (
      !(await confirm({
        title: t("records.detail.deleteRecord", { object: one }),
        body: t("records.detail.confirmDelete", { name: row.name }),
        confirmText: t("common.delete"),
        danger: true,
      }))
    )
      return;
    try {
      await remove.mutateAsync(row.id);
      if (onClose) onClose();
      else nav(`/${object}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };
  return (
    <div className="shrink-0">
      <button
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        data-slot="dropdown-menu-trigger"
        aria-label={`${t("common.more")}…`}
        className={N.d_moreButton}
        onClick={() => setOpen(!open)}
      >
        <Icon name="ellipsis" />
      </button>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} align="end">
        <div style={{ minWidth: 180 }}>
          <div
            role="menuitem"
            tabIndex={0}
            className="tv-menu-item"
            onClick={() => (
              navigator.clipboard?.writeText(onClose ? new URL(`/${object}/${row.id}`, location.origin).href : location.href),
              setOpen(false),
              toast(t("common.copied"))
            )}
          >
            <Icon name="link" />
            {t("records.detail.copyLink")}
          </div>
          {!locked && (
            <>
              <div className="tv-menu-sep" />
              <div role="menuitem" tabIndex={0} className="tv-menu-item text-destructive" onClick={del}>
                <Icon name="trash-2" />
                {t("records.detail.deleteRecord", { object: t(`objects.${object}.one`) })}
              </div>
            </>
          )}
        </div>
      </Popover>
    </div>
  );
}

function Related({ object, row, tab }: { object: RecordObject; row: Row; tab: "contacts" | "opportunities" }) {
  const companyId = object === "companies" ? row.id : (row.companyId as string | undefined);
  const list = useInfiniteList(tab, { filter: companyId ? { companyId } : {}, pageSize: 50 }, !!companyId);
  return (
    <>
      <RecordTable object={tab} rows={list.rows} labels={list.labels} cols={ui[tab].columns.filter((c) => c !== "companyId")} onSort={() => {}} />
      {list.hasMore && <LoadMore busy={list.loadingMore} onClick={list.loadMore} />}
    </>
  );
}

/** 联系人和商机按所属公司统计；任务数由详情接口按当前成员可见范围查询。 */
function useTabCounts(object: RecordObject, row?: Row, relatedTaskCount?: number): Record<string, number | undefined> {
  const companyId = object === "companies" ? row?.id : (row?.companyId as string | undefined);
  const filter = companyId ? { companyId } : {};
  const contacts = useList("contacts", { filter, pageSize: 1 }, !!companyId && object !== "opportunities" && ui[object].tabs.includes("contacts"));
  const opportunities = useList("opportunities", { filter, pageSize: 1 }, !!companyId && ui[object].tabs.includes("opportunities"));
  return { tasks: relatedTaskCount, mail: 0, attachments: 0, contacts: contacts.data?.meta.total, opportunities: opportunities.data?.meta.total };
}

/** 「所属公司」卡片里从公司带出来的字段：读的是公司记录，改了也改公司。 */
function CompanyFields({ id, fields }: { id: string; fields: string[] }) {
  const q = useRecord("companies", id);
  const company = q.data?.data;
  if (!company) return null;
  return (
    <>
      {fields.map((k) =>
        k === "_address" ? (
          <AddressRow key={company.id + ":" + k} object="companies" row={company} canEdit />
        ) : (
          <FieldRow key={k} object="companies" row={company} labels={q.data?.labels} k={k} canEdit />
        ),
      )}
    </>
  );
}

function DetailPage({ object, id, onClose }: { object: RecordObject; id: string; onClose?: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const q = useRecord(object, id);
  const Surface = onClose ? "section" : "main";
  const [tab, setTab] = useState("activity");
  const [converting, setConverting] = useState(false);
  const cfg = ui[object];
  const row = q.data?.data;
  const labels = q.data?.labels;
  const counts = useTabCounts(object, row, q.data?.relatedTaskCount);
  if (q.isError)
    return (
      <Surface className={N.d_main}>
        <section className="space-y-3 py-8" role="alert">
          <h1 className="text-lg font-semibold">
            {q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404) ? t("records.detail.notAvailable") : q.error.message}
          </h1>
          <Link to={`/${object}`} className="text-sm text-primary hover:underline">
            {t("records.detail.backToList")}
          </Link>
        </section>
      </Surface>
    );
  if (!row)
    return (
      <Surface className={N.d_main}>
        <p className="py-8 text-sm text-muted-foreground" role="status">
          {t("records.detail.loading")}
        </p>
      </Surface>
    );
  const converted = object === "leads" && Boolean(row.convertedAt);
  const conversionAccess = q.data?.leadConversion;
  const links = [
    ["companies", row.convertedCompanyId],
    ["contacts", row.convertedContactId],
    ["opportunities", row.convertedOpportunityId],
  ] as const;
  return (
    <Surface className={N.d_main}>
      {converting && conversionAccess?.execute && !converted && <LeadConvertForm lead={row} access={conversionAccess} onClose={() => setConverting(false)} />}
      <div className={N.d_container}>
        <div className={N.d_frame}>
          <div className={N.d_scroll}>
            <div className={N.d_grid}>
              <header className={N.d_header}>
                <p className={N.d_headerKicker}>{t(`objects.${object}.title`)}</p>
                <div className={N.d_headerInner}>
                  <div className={N.d_titleRow}>
                    <button
                      type="button"
                      aria-label={t("records.detail.backToList")}
                      className={N.d_backButton}
                      onClick={() => (onClose ? onClose() : history.length > 1 ? nav(-1) : nav(`/${object}`))}
                    >
                      <Icon name="arrow-left" className="size-4" />
                    </button>
                    <div className={N.d_titleWrap}>
                      <div role="heading" aria-level={1} className={N.d_title}>
                        {cfg.titlePrefix && row[cfg.titlePrefix] ? (
                          <>
                            <TitlePart object={object} row={row} k={cfg.titlePrefix} labels={labels} />
                            <span aria-hidden="true" className={N.d_titleSep}>
                              /
                            </span>
                          </>
                        ) : null}
                        {converted ? <span>{row.name}</span> : <TitlePart object={object} row={row} k="name" />}
                        {cfg.subtitle && row[cfg.subtitle] ? (
                          <>
                            <span aria-hidden="true" className={N.d_titleSep}>
                              /
                            </span>
                            {converted ? <span>{String(row[cfg.subtitle])}</span> : <TitlePart object={object} row={row} k={cfg.subtitle} labels={labels} />}
                          </>
                        ) : null}
                      </div>
                    </div>
                    <MoreMenu object={object} row={row} onClose={onClose} locked={converted} />
                  </div>
                  {object === "leads" && conversionAccess?.execute && !converted && (
                    <div className={N.d_chips}>
                      <button type="button" data-slot="button" className={N.d_convertButton} onClick={() => setConverting(true)}>
                        <Icon name="arrow-right-left" />
                        {t("records.detail.convert")}
                      </button>
                    </div>
                  )}
                  {converted && (
                    <section className="space-y-2 text-sm" aria-label={t("records.convertFlow.destinations")}>
                      <p>{t("records.convertFlow.readonly")}</p>
                      {links.map(([target, ref]) =>
                        typeof ref === "string" && labels?.records[ref] ? (
                          <Link key={target} className="mr-3 text-primary underline" to={`/${target}/${ref}`}>
                            {t(`objects.${target}.one`)}：{labels.records[ref]}
                          </Link>
                        ) : null,
                      )}
                    </section>
                  )}
                  {cfg.body && row[cfg.body] ? (
                    <div className="leading-relaxed break-words whitespace-pre-wrap text-sm">
                      <strong>{t(`fields.${cfg.body}`)}</strong>：{String(row[cfg.body])}
                    </div>
                  ) : null}
                </div>
              </header>
              <section className={N.d_aside}>
                <div className={N.d_asideStack}>
                  {cfg.cards.map((c) => (
                    <InfoCard key={c.title} title={t(c.title)}>
                      {c.fields.map((k) =>
                        k === "_address" ? (
                          object === "leads" || object === "companies" ? (
                            <AddressRow key={k} object={object} row={row} canEdit />
                          ) : null
                        ) : (
                          <FieldRow key={k} object={object} row={row} labels={labels} k={k} canEdit />
                        ),
                      )}
                      {c.company && typeof row.companyId === "string" && <CompanyFields id={row.companyId} fields={c.company} />}
                    </InfoCard>
                  ))}
                </div>
              </section>
              <div className="min-w-0 @3xl:col-start-1 @3xl:row-start-2 @3xl:flex @3xl:min-h-0 @3xl:flex-col">
                <div className={N.d_tabsBar}>
                  <div className={N.d_tabsLine}>
                    <div role="tablist" className={N.d_tabList}>
                      {cfg.tabs.map((k) => (
                        <button
                          key={k}
                          type="button"
                          role="tab"
                          aria-selected={tab === k}
                          className={tab === k ? N.d_tabOn : N.d_tabOff}
                          onClick={() => setTab(k)}
                        >
                          <Icon name={TAB_ICON[k] ?? "dot"} className="size-4 max-md:hidden" />
                          {t(`records.detail.${k}`)}
                          {counts[k] !== undefined && <span className={N.d_tabCount}>{counts[k]}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className={N.d_feed}>
                  {tab === "activity" ? (
                    <Activity object={object} id={row.id} />
                  ) : tab === "contacts" && object === "opportunities" ? (
                    <OpportunityContacts
                      id={row.id}
                      companyId={typeof row.companyId === "string" ? row.companyId : undefined}
                      renderContact={(contactId, close) => <DetailPage key={contactId} object="contacts" id={contactId} onClose={close} />}
                    />
                  ) : tab === "contacts" || tab === "opportunities" ? (
                    <Related object={object} row={row} tab={tab} />
                  ) : (
                    <p className="py-10 text-center text-sm text-muted-foreground">{t("records.detail.soon", { m: milestoneOfTab[tab] ?? "M2" })}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Surface>
  );
}
