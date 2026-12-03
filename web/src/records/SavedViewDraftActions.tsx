import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { useToast } from "../ui/feedback";
import { Button } from "../ui/primitives";
import type { RecordObject } from "./config";
import { viewConfigForSave, type SavedViewDetail } from "./saved-view-state";
import type { ListState } from "./state";

export function SavedViewDraftActions({
  object,
  viewId,
  version,
  state,
  onDiscard,
  onSaved,
}: {
  object: RecordObject;
  viewId: string;
  version?: string;
  state: ListState;
  onDiscard: () => void;
  onSaved: (result: SavedViewDetail) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflicted, setConflicted] = useState(false);
  const save = async () => {
    if (!version || busy.current || conflicted) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await api.put<SavedViewDetail>("/v1/views/" + encodeURIComponent(viewId) + "/state?" + new URLSearchParams({ object }), {
        expectedStateVersion: version,
        state: viewConfigForSave(object, state),
      });
      onSaved(result);
      toast(t("records.savedViews.originalSaved"));
    } catch (e) {
      if (e instanceof ApiError && e.code === "SAVED_VIEW_STATE_CONFLICT") setConflicted(true);
      setError(e instanceof ApiError ? e.message : t("records.savedViewForm.failed"));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status">{t("records.savedViews.temporary")}</p>
        {version ? (
          <Button small disabled={saving || conflicted} onClick={() => void save()}>
            {t("records.savedViews.saveOriginal")}
          </Button>
        ) : null}
        <Button
          variant="outline"
          small
          disabled={saving}
          onClick={() => {
            if (!busy.current) onDiscard();
          }}
        >
          {t("records.savedViews.discard")}
        </Button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
