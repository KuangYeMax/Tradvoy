import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { LeadDuplicate } from "../../../shared/lead-duplicates";
import { api, boundTenantId } from "../lib/api";
import { useDict } from "../lib/dict";
import { Icon } from "../ui/icons";
import { recordsKey, type Row } from "./data";

const leadSlot = "\u0000lead\u0000";

export function LeadDuplicateNotice({ row }: { row: Row }) {
  const { t } = useTranslation();
  const dict = useDict();
  const open = dict.option(row.statusId)?.kind === "open";
  const tenant = boundTenantId();
  const query = useQuery({
    queryKey: [...recordsKey("leads"), "duplicates", tenant, row.id],
    queryFn: () => api.get<{ data: LeadDuplicate[] }>(`/v1/records/leads/${row.id}/duplicates`),
    enabled: open && Boolean(tenant),
    retry: false,
    gcTime: 0,
  });
  const candidates = query.data?.data;
  if (!open || !tenant || query.isError || query.isFetching || !candidates?.length) return null;
  return (
    <section
      aria-label={t("records.duplicates.title")}
      className="rounded-xl border border-border bg-[color-mix(in_oklab,var(--status-warning)_7%,var(--card))] px-2 py-3 shadow-xs"
    >
      <h3 className="flex items-center gap-1.5 px-2 pb-1.5 text-sm font-medium">
        <Icon name="triangle-alert" className="size-4 text-warning" aria-hidden />
        {t("records.duplicates.title")}
      </h3>
      <ul>
        {candidates.map((candidate) => {
          const reasons = candidate.matched.map((reason) => t("records.duplicates." + reason)).join(t("records.duplicates.separator"));
          const [before, after] = t("records.duplicates.reasons", { lead: leadSlot, reasons }).split(leadSlot);
          return (
            <li key={candidate.id} className="min-w-0 px-2 py-1.5 text-sm leading-relaxed break-words">
              {before}
              <Link className="font-medium text-primary hover:underline" to={"/leads/" + candidate.id}>
                {[candidate.name, candidate.company].filter(Boolean).join(" / ")}
              </Link>
              {after}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
