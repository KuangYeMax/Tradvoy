import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { Input } from "../ui/primitives";

type Place = { country: string; state: string | null; label: string };

export function AddressPlaceSearch({ onPick }: { onPick: (place: Place) => void }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("zh") ? "zh-CN" : "en";
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const composing = useRef(false);
  useEffect(() => {
    if (editing) return;
    const timer = window.setTimeout(() => setQuery(typed.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [typed, editing]);
  const current = Boolean(query) && !editing && text.trim() === query;
  const result = useQuery({
    queryKey: ["geography", "places", locale, query],
    enabled: current,
    staleTime: 60_000,
    queryFn: () => api.get<{ data: Place[] }>(`/v1/geography/places?${new URLSearchParams({ q: query, locale })}`),
  });
  return (
    <div className="grid gap-1">
      <Input
        autoFocus
        aria-label={t("records.detail.searchPlaces")}
        placeholder={t("records.detail.searchPlaces")}
        maxLength={100}
        value={text}
        onCompositionStart={() => {
          composing.current = true;
          setEditing(true);
        }}
        onCompositionEnd={(e) => {
          composing.current = false;
          setEditing(false);
          setTyped(e.currentTarget.value);
        }}
        onChange={(e) => {
          setText(e.currentTarget.value);
          if (!composing.current && !(e.nativeEvent as InputEvent).isComposing) setTyped(e.currentTarget.value);
        }}
      />
      {current && result.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("records.detail.subdivisionsUnavailable")}
        </p>
      )}
      {current && result.data?.data.length === 0 && <p className="text-sm text-muted-foreground">{t("common.noResults")}</p>}
      {current && Boolean(result.data?.data.length) && (
        <ul className="grid max-h-48 overflow-y-auto" aria-label={t("records.detail.placeResults")}>
          {result.data?.data.map((place) => (
            <li key={`${place.country}:${place.state ?? ""}`}>
              <button
                type="button"
                className="tv-menu-item w-full truncate text-left"
                onClick={() => {
                  onPick(place);
                  setText("");
                  setTyped("");
                  setQuery("");
                }}
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
