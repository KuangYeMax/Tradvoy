import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { Select } from "../ui/select";

type Region = { code: string; name: string; zhName?: string };

export function useSubdivisions(country: string) {
  return useQuery({
    queryKey: ["geography", "subdivisions", country],
    enabled: /^[A-Z]{2}$/.test(country),
    staleTime: Infinity,
    queryFn: () => api.get<{ data: Region[] }>(`/v1/geography/subdivisions?country=${encodeURIComponent(country)}`),
  });
}

export function subdivisionName(rows: Region[], value: string, zh: boolean): string {
  const match = rows.find((region) => region.code === value);
  return (zh ? (match?.zhName ?? match?.name) : match?.name) ?? value;
}

export function SubdivisionChoice({ country, value, label, onChange }: { country: string; value: string; label: string; onChange: (code: string) => void }) {
  const { t, i18n } = useTranslation();
  const result = useSubdivisions(country);
  const rows = result.data?.data ?? [];
  const zh = i18n.language.startsWith("zh");
  return (
    <>
      <Select
        aria-label={label}
        value={value || null}
        valueLabel={value}
        options={[["", t("common.none")], ...rows.map((r): [string, string] => [r.code, (zh ? r.zhName : undefined) ?? r.name])]}
        placeholder={t("common.none")}
        disabled={!country || result.isPending || result.isError}
        onValueChange={onChange}
      />
      {result.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("records.detail.subdivisionsUnavailable")}
        </p>
      )}
    </>
  );
}
