import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { useToast } from "../ui/feedback";
import { Button, Dialog, Field, Input } from "../ui/primitives";
import type { RecordObject } from "./config";

export type SavedViewAction = { kind: "rename" | "remove"; id: string; name: string };

export function SavedViewManageDialog({ object, action, onClose }: { object: RecordObject; action: SavedViewAction; onClose: () => void }) {
  const { t } = useTranslation();
  const message = (key: string) => t("records.savedViewManage." + key);
  const [name, setName] = useState(action.name);
  const [error, setError] = useState("");
  const query = useQueryClient();
  const toast = useToast();
  const form = useId();
  const saving = useRef(false);
  const deleting = action.kind === "remove";
  const permitted = deleting || (name.trim() !== "" && name.trim() !== action.name);
  const change = useMutation({
    retry: false,
    mutationFn: () => {
      const path = "/v1/views/" + encodeURIComponent(action.id);
      return deleting ? api.del(path) : api.patch(path, { name: name.trim() });
    },
  });
  const submit = async () => {
    if (saving.current || !permitted) return;
    saving.current = true;
    setError("");
    try {
      await change.mutateAsync();
      void query.invalidateQueries({ queryKey: ["saved-views", object] });
      toast(message(deleting ? "removed" : "renamed"));
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : message("failed"));
    } finally {
      saving.current = false;
    }
  };
  const close = () => {
    if (!saving.current) onClose();
  };
  return (
    <Dialog
      title={message(deleting ? "remove" : "rename")}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={change.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={form} danger={deleting} disabled={!permitted || change.isPending}>
            {deleting ? message("confirmRemove") : t("common.save")}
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
        {deleting ? (
          <p>{t("records.savedViewManage.removeQuestion", { name: action.name })}</p>
        ) : (
          <Field label={message("name")}>
            <Input aria-label={message("name")} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        {error ? <p role="alert">{error}</p> : null}
      </form>
    </Dialog>
  );
}
