import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useHref } from "react-router";
import { useToast } from "../ui/feedback";
import { Button, Input } from "../ui/primitives";
import type { RecordObject } from "./config";

export function SavedViewLink({ object, viewId }: { object: RecordObject; viewId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const href = useHref({ pathname: "/" + object, search: "?" + new URLSearchParams({ sv: viewId }) });
  const [manualLink, setManualLink] = useState("");
  const copy = async () => {
    // Rebuild from the saved identifier, not the address bar or unsaved filter state.
    const url = new URL(href, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManualLink("");
      toast(t("records.savedViews.linkCopied"));
    } catch {
      setManualLink(url);
    }
  };
  return (
    <>
      <Button variant="outline" small icon="link" onClick={() => void copy()}>
        {t("records.savedViews.copyLink")}
      </Button>
      {manualLink ? (
        <div className="grid gap-1">
          <p role="status">{t("records.savedViews.copyManually")}</p>
          <Input aria-label={t("records.savedViews.linkLabel")} value={manualLink} readOnly onFocus={(e) => e.currentTarget.select()} />
        </div>
      ) : null}
    </>
  );
}
