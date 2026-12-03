import { GripVertical } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../../lib/api";
import { optionDisplayName } from "../../lib/dict";
import type { OptionItem } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Badge, Button, Card, Dialog, Field, IconButton, Input } from "../../ui/primitives";
import { Select } from "../../ui/select";
import { DataTable, type Column } from "../../ui/table";
import { OptionColorCell, OptionColorDialog } from "./OptionColor";
import { useOptionOrder } from "./option-order";
import { localeOptions } from "./options";

const optionSets = ["leadStatus", "companyStatus", "stage", "invalidReason", "churnReason", "lostReason", "pauseReason", "contactRole"] as const;
type OptionGroup = (typeof optionSets)[number];

function RenameOption({ row, onClose }: { row: OptionItem; onClose: () => void }) {
  const { t } = useTranslation();
  const msg = (k: string) => t("optionConfig." + k);
  const toast = useToast();
  const client = useQueryClient();
  const form = useId();
  const [locale, setLocale] = useState("default");
  const [names, setNames] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const before = (key: string) => (key === "default" ? row.label : (row.labels[key] ?? ""));
  const edits = Object.entries(names).filter(([key, name]) => name.trim() !== before(key));
  const close = () => {
    if (!busy.current) onClose();
  };
  const submit = async () => {
    if (!edits.length || busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    const values = Object.fromEntries(edits.map(([key, name]) => [key, name.trim() || null]));
    const { default: label, ...labels } = values;
    try {
      await api.patch("/v1/options/" + encodeURIComponent(row.id) + "/labels", {
        ...(label !== undefined && { label }),
        ...(Object.keys(labels).length && { labels }),
      });
      void client.invalidateQueries({ queryKey: ["managed-options"] });
      void client.invalidateQueries({ queryKey: ["options"] });
      toast(msg("saved"));
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : msg("failed"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <Dialog
      title={msg("rename")}
      onClose={close}
      footer={
        <>
          <Button variant="outline" disabled={pending} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={form} disabled={pending || !edits.length}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label={msg("language")}>
          <Select
            aria-label={msg("language")}
            disabled={pending}
            value={locale}
            onValueChange={setLocale}
            options={[["default", msg("defaultLanguage")], ...localeOptions]}
          />
        </Field>
        <Field label={msg("displayName")}>
          <Input
            aria-label={msg("displayName")}
            value={names[locale] ?? before(locale)}
            disabled={pending}
            maxLength={80}
            onChange={(e) => setNames({ ...names, [locale]: e.target.value })}
          />
        </Field>
        <p className="text-sm text-muted-foreground">{msg("emptyUsesDefault")}</p>
        {error ? <p role="alert">{error}</p> : null}
      </form>
    </Dialog>
  );
}

type ManagedOptions = { data: OptionItem[]; meta: { page: number; pageSize: number; hasMore: boolean } };

export function BusinessOptions() {
  const { t, i18n } = useTranslation();
  const msg = (k: string) => t("optionConfig." + k);
  usePage([{ label: msg("settings"), to: "/settings" }, { label: msg("title") }]);
  const [group, setGroup] = useState<OptionGroup>("stage");
  const [page, setPage] = useState(1);
  const [renaming, setRenaming] = useState<OptionItem>();
  const [recoloring, setRecoloring] = useState<OptionItem>();
  const rows = useQuery({
    queryKey: ["managed-options", group, page],
    queryFn: () => api.get<ManagedOptions>("/v1/options/manage?" + new URLSearchParams({ set: group, page: String(page) })),
  });
  const nameOf = (o: OptionItem) => optionDisplayName(o, i18n.language, t);
  const order = useOptionOrder(group, rows.data?.data ?? [], rows.data?.meta ?? { page, pageSize: 20, hasMore: false });
  const columns: Column<OptionItem>[] = [
    {
      key: "order",
      title: <span className="sr-only">{msg("order")}</span>,
      render: (o) => (
        <div className="flex items-center">
          <span aria-hidden="true" data-option-grip className="cursor-grab p-2" {...order.handle(o)}>
            <GripVertical size={16} />
          </span>
          <IconButton
            icon="arrow-up"
            label={t("optionConfig.moveUp", { name: nameOf(o) })}
            disabled={order.pending || !order.canMove(o.id, -1)}
            onClick={() => void order.move(o, -1)}
          />
          <IconButton
            icon="arrow-down"
            label={t("optionConfig.moveDown", { name: nameOf(o) })}
            disabled={order.pending || !order.canMove(o.id, 1)}
            onClick={() => void order.move(o, 1)}
          />
        </div>
      ),
    },
    {
      key: "name",
      title: msg("displayName"),
      render: (o) => (
        <div className="flex flex-wrap items-center gap-2">
          <OptionColorCell row={o} name={nameOf(o)} onChange={() => setRecoloring(o)} />
          {nameOf(o)}
          {o.builtin ? <Badge variant="success">{msg("builtin")}</Badge> : null}
        </div>
      ),
    },
    ...(group === "stage"
      ? [
          { key: "kind", title: msg("kindLabel"), render: (o: OptionItem) => msg("kind." + o.kind) },
          {
            key: "probability",
            title: msg("probability"),
            render: (o: OptionItem) =>
              o.probability === null ? "—" : new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 2 }).format(o.probability),
          },
        ]
      : []),
    { key: "state", title: msg("status"), render: (o) => msg(o.archived ? "archived" : "active") },
    {
      key: "actions",
      title: msg("actions"),
      align: "right",
      render: (o) => <IconButton icon="pencil" label={t("optionConfig.renameNamed", { name: nameOf(o) })} onClick={() => setRenaming(o)} />,
    },
  ];

  return (
    <Page title={msg("title")} desc={msg("desc")}>
      <div className="flex flex-col items-start gap-4 lg:flex-row">
        <Card className="w-full lg:w-56">
          <nav aria-label={msg("groups")} className="grid gap-1">
            {optionSets.map((set) => (
              <Button
                key={set}
                variant={set === group ? "primary" : "outline"}
                small
                aria-pressed={set === group}
                onClick={() => {
                  order.endDrag();
                  setGroup(set);
                  setPage(1);
                }}
              >
                {msg("sets." + set)}
              </Button>
            ))}
          </nav>
        </Card>
        <Card className="w-full min-w-0 flex-1" title={msg("sets." + group)} desc={msg("paneHelp")}>
          {rows.isPending ? (
            <p role="status">{msg("loading")}</p>
          ) : rows.isError ? (
            <p role="alert">{rows.error instanceof ApiError ? rows.error.message : msg("failed")}</p>
          ) : (
            <>
              <DataTable columns={columns} rows={rows.data.data} rowKey={(row) => row.id} rowProps={order.rowProps} footer={false} empty={msg("empty")} />
              <p className="mt-2 text-sm text-muted-foreground">{msg("orderHelp")}</p>
              {page > 1 || rows.data.meta.hasMore ? (
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="outline"
                    small
                    disabled={page <= 1}
                    onClick={() => {
                      order.endDrag();
                      setPage(page - 1);
                    }}
                  >
                    {msg("previous")}
                  </Button>
                  <Button
                    variant="outline"
                    small
                    disabled={!rows.data.meta.hasMore}
                    onClick={() => {
                      order.endDrag();
                      setPage(page + 1);
                    }}
                  >
                    {msg("next")}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </Card>
      </div>
      {recoloring ? <OptionColorDialog key={recoloring.id} row={recoloring} name={nameOf(recoloring)} onClose={() => setRecoloring(undefined)} /> : null}
      {renaming ? <RenameOption key={renaming.id} row={renaming} onClose={() => setRenaming(undefined)} /> : null}
    </Page>
  );
}
