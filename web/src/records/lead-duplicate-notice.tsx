import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { LeadDuplicate } from "../../../shared/lead-duplicates";
import { Icon } from "../ui/icons";

const leadSlot = "\u0000lead\u0000";

export function LeadDuplicateNotice({ candidates }: { candidates?: LeadDuplicate[] }) {
  const { t } = useTranslation();
  if (!candidates?.length) return null;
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
