import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { useToast } from "../ui/feedback";
import { Button, Dialog, Field, Input } from "../ui/primitives";
import { Select } from "../ui/select";
import { type RecordObject, ui } from "./config";
import { apiFilter, type ListState } from "./state";

type Mode = "new" | "copy";
type Visibility = "private" | "company";

function viewConfig(object: RecordObject, source?: ListState) {
  if (!source) return { mode: ui[object].defaultMode };
  const defaults = ui[object].columns;
  const customCols = source.cols.length !== defaults.length || source.cols.some((key, i) => key !== defaults[i]);
  return {
    mode: source.mode,
    scope: source.scope,
    ...(source.q ? { q: source.q } : {}),
    filter: apiFilter(source.filter),
    sort: source.sort,
    group: source.group,
    ...(customCols ? { cols: source.cols } : {}),
  };
}

export function SavedViewCreator({ object, state }: { object: RecordObject; state: ListState }) {
  const { t } = useTranslation();
  const term = (key: string) => t("records.savedViewForm." + key);
  const [mode, setMode] = useState<Mode>();
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [error, setError] = useState("");
  const captured = useRef<ListState | undefined>(undefined);
  const saving = useRef(false);
  const query = useQueryClient();
  const toast = useToast();
  const formId = useId();
  const mutation = useMutation({
    retry: false,
    mutationFn: () =>
      api.post<{ data: { configurationRestricted: boolean } }>("/v1/views", {
        object,
        name: name.trim(),
        visibility,
        state: viewConfig(object, captured.current),
      }),
  });
  const open = (kind: Mode) => {
    captured.current = kind === "copy" ? state : undefined;
    setName("");
    setVisibility("private");
    setError("");
    setMode(kind);
  };
  const close = () => {
    if (!saving.current) setMode(undefined);
  };
  const submit = async () => {
    if (saving.current || !name.trim()) return;
    saving.current = true;
    setError("");
    try {
      const result = await mutation.mutateAsync();
      void query.invalidateQueries({ queryKey: ["saved-views", object] });
      setMode(undefined);
      toast(term(result.data.configurationRestricted ? "savedRestricted" : "saved"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : term("failed"));
    } finally {
      saving.current = false;
    }
  };
  return (
    <>
      <Button variant="outline" small onClick={() => open("new")}>
        {term("new")}
      </Button>
      <Button variant="outline" small onClick={() => open("copy")}>
        {term("copy")}
      </Button>
      {mode && (
        <Dialog
          title={term(mode)}
          onClose={close}
          footer={
            <>
              <Button variant="outline" disabled={mutation.isPending} onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" form={formId} disabled={!name.trim() || mutation.isPending}>
                {t("common.save")}
              </Button>
            </>
          }
        >
          <form
            id={formId}
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field label={term("name")}>
              <Input aria-label={term("name")} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={term("visibility")}>
              <Select
                aria-label={term("visibility")}
                value={visibility}
                options={[
                  ["private", term("private")],
                  ["company", term("company")],
                ]}
                onValueChange={(value) => setVisibility(value === "company" ? "company" : "private")}
              />
            </Field>
            {visibility === "company" ? <p>{term("sharingNotice")}</p> : null}
            {error ? <p role="alert">{error}</p> : null}
          </form>
        </Dialog>
      )}
    </>
  );
}
