// 商机「联系人」页签：已参与与同公司的其它在职联系人各自分页，加入前明确选择角色。
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, ApiError } from "../lib/api";
import { useDict } from "../lib/dict";
import { useConfirm } from "../ui/confirm";
import { useToast } from "../ui/feedback";
import { Button, Dialog } from "../ui/primitives";
import { Select } from "../ui/select";
import { LoadMore } from "./activity";
import { recordsKey } from "./data";

type Person = { id: string; name: string; jobTitle: string | null; roleId: string | null };
type Page = { data: Person[]; next: string | null; canEdit: boolean };
type Mode = "assigned" | "available";
type Change = { kind: "add" | "update"; contactId: string; roleId: string } | { kind: "remove"; contactId: string };

function usePeople(id: string, mode: Mode) {
  return useInfiniteQuery({
    queryKey: [...recordsKey("opportunities"), id, "contacts", mode],
    queryFn: ({ pageParam }) => api.get<Page>(`/v1/records/opportunities/${id}/contacts?mode=${mode}${pageParam ? `&after=${pageParam}` : ""}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
}

export function OpportunityContacts({ id }: { id: string }) {
  const { t } = useTranslation();
  const d = useDict();
  const q = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const assigned = usePeople(id, "assigned");
  const available = usePeople(id, "available");
  const [adding, setAdding] = useState<Person>();
  const [role, setRole] = useState("");
  const choices = d.optionsOf("contactRole").map((o) => ({ value: o.id, label: d.optionLabel(o) }));
  const canEdit = assigned.data?.pages[0]?.canEdit === true && available.data?.pages[0]?.canEdit === true;
  const change = useMutation({
    mutationFn: (x: Change) => {
      const url = `/v1/records/opportunities/${id}/contacts`;
      if (x.kind === "add") return api.post(url, { contactId: x.contactId, roleId: x.roleId });
      if (x.kind === "update") return api.patch(`${url}/${x.contactId}`, { roleId: x.roleId });
      return api.del(`${url}/${x.contactId}`);
    },
    onSuccess: async (_, action) => {
      if (action.kind === "add") {
        setAdding(undefined);
        setRole("");
      }
      await q.invalidateQueries({ queryKey: recordsKey("opportunities") });
    },
    onError: (e) => toast((e instanceof ApiError ? e.details[0]?.message : undefined) ?? e.message, "error"),
  });

  const remove = async (person: Person) => {
    if (await confirm({ title: t("records.dealContacts.remove"), body: t("records.dealContacts.removeHint", { name: person.name }) }))
      change.mutate({ kind: "remove", contactId: person.id });
  };

  const section = (mode: Mode, people: ReturnType<typeof usePeople>) => (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{t(`records.dealContacts.${mode}`)}</h3>
      {people.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {people.error.message}
        </p>
      ) : people.isPending ? (
        <p className="text-sm text-muted-foreground">{t("records.dealContacts.loading")}</p>
      ) : people.data.pages.every((p) => p.data.length === 0) ? (
        <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">{t("records.dealContacts.empty")}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {people.data.pages
            .flatMap((p) => p.data)
            .map((person) => (
              <li key={person.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <Link to={`/contacts/${person.id}`} className="font-medium hover:underline">
                    {person.name}
                  </Link>
                  {person.jobTitle && <div className="text-xs text-muted-foreground">{person.jobTitle}</div>}
                </div>
                {mode === "assigned" ? (
                  canEdit ? (
                    <>
                      <Select
                        size="sm"
                        className="w-36"
                        aria-label={t("records.dealContacts.roleFor", { name: person.name })}
                        value={person.roleId}
                        valueLabel={d.optionLabel(d.option(person.roleId))}
                        options={choices}
                        disabled={change.isPending || !choices.length}
                        onValueChange={(nextRole) => nextRole !== person.roleId && change.mutate({ kind: "update", contactId: person.id, roleId: nextRole })}
                      />
                      <Button small variant="ghost" disabled={change.isPending} onClick={() => void remove(person)}>
                        {t("records.dealContacts.remove")}
                      </Button>
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground">{d.optionLabel(d.option(person.roleId))}</span>
                  )
                ) : canEdit ? (
                  <Button
                    small
                    variant="outline"
                    disabled={change.isPending}
                    onClick={() => {
                      setRole("");
                      setAdding(person);
                    }}
                  >
                    {t("records.dealContacts.add")}
                  </Button>
                ) : null}
              </li>
            ))}
        </ul>
      )}
      {people.hasNextPage && <LoadMore busy={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()} />}
    </section>
  );

  return (
    <div className="space-y-4">
      {section("assigned", assigned)}
      {section("available", available)}
      {adding && (
        <Dialog
          title={t("records.dealContacts.chooseRole", { name: adding.name })}
          width={440}
          onClose={() => !change.isPending && setAdding(undefined)}
          footer={
            <>
              <Button variant="cancel" disabled={change.isPending} onClick={() => setAdding(undefined)}>
                {t("common.cancel")}
              </Button>
              <Button disabled={!role || change.isPending} onClick={() => change.mutate({ kind: "add", contactId: adding.id, roleId: role })}>
                {t("common.confirm")}
              </Button>
            </>
          }
        >
          <Select
            aria-label={t("records.dealContacts.roleFor", { name: adding.name })}
            value={role}
            options={choices}
            onValueChange={setRole}
            disabled={change.isPending}
          />
        </Dialog>
      )}
    </div>
  );
}
