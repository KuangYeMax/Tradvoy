// 商机「联系人」页签：已参与与同公司的其它在职联系人各自分页，加入前明确选择角色。
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, ApiError } from "../lib/api";
import { useDict } from "../lib/dict";
import { useConfirm } from "../ui/confirm";
import { useToast } from "../ui/feedback";
import { Drawer } from "../ui/Drawer";
import { Button, Dialog } from "../ui/primitives";
import { Select } from "../ui/select";
import { LoadMore } from "./activity";
import { recordsKey } from "./data";
import { NewRecordDialog } from "./form";

type Person = {
  id: string;
  name: string;
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  primary: boolean;
  canEditContact: boolean;
  roleId: string | null;
};
type Page = { data: Person[]; next: string | null; canEdit: boolean; canCreateContact: boolean };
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

export function OpportunityContacts({
  id,
  companyId,
  renderContact,
}: {
  id: string;
  companyId?: string;
  renderContact: (id: string, close: () => void) => ReactNode;
}) {
  const { t } = useTranslation();
  const d = useDict();
  const q = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const assigned = usePeople(id, "assigned");
  const available = usePeople(id, "available");
  const [adding, setAdding] = useState<Person>();
  const [role, setRole] = useState("");
  const [opened, setOpened] = useState<Person>();
  const [creating, setCreating] = useState(false);
  const closeContact = () => {
    setOpened(undefined);
    void q.invalidateQueries({ queryKey: [...recordsKey("opportunities"), id, "contacts"] });
  };
  const canCreate = !!companyId && available.data?.pages[0]?.canCreateContact === true;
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

  const primary = useMutation({
    mutationFn: (person: Person) => api.patch(`/v1/records/contacts/${person.id}`, { primary: !person.primary }),
    onSettled: async () => {
      await Promise.all([
        q.invalidateQueries({ queryKey: recordsKey("contacts") }),
        q.invalidateQueries({ queryKey: [...recordsKey("opportunities"), id, "contacts"] }),
      ]);
    },
    onError: (e) => toast((e instanceof ApiError ? e.details[0]?.message : undefined) ?? e.message, "error"),
  });
  const setPrimary = async (person: Person) => {
    const action = person.primary ? "unsetPrimary" : "setPrimary";
    if (
      await confirm({
        title: t(`records.dealContacts.${action}`, { name: person.name }),
        body: t(`records.dealContacts.${action}Hint`),
      })
    )
      primary.mutate(person);
  };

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
                {person.canEditContact ? (
                  <button
                    type="button"
                    className="rounded-sm p-1 text-muted-foreground hover:text-primary"
                    aria-pressed={person.primary}
                    aria-label={t(`records.dealContacts.${person.primary ? "unsetPrimary" : "setPrimary"}`, { name: person.name })}
                    disabled={primary.isPending}
                    onClick={() => void setPrimary(person)}
                  >
                    <Star aria-hidden="true" className={person.primary ? "size-4 fill-primary text-primary" : "size-4"} />
                  </button>
                ) : person.primary ? (
                  <Star role="img" aria-label={t("fields.primary")} className="size-4 fill-primary text-primary" />
                ) : null}
                <Link
                  to={`/contacts/${person.id}`}
                  className="flex min-w-0 flex-1 items-baseline gap-3 py-1 hover:underline"
                  onClick={(event) => {
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey ||
                      !window.matchMedia("(min-width: 768px)").matches
                    )
                      return;
                    event.preventDefault();
                    setOpened(person);
                  }}
                >
                  <span className="max-w-[60%] shrink-0 truncate text-sm font-medium" title={person.name}>
                    {person.name}
                  </span>
                  <span
                    className="min-w-0 truncate text-xs text-muted-foreground tabular-nums"
                    title={[person.jobTitle, person.phone, person.email].filter(Boolean).join(" · ")}
                  >
                    {[person.jobTitle, person.phone, person.email].filter(Boolean).join(" · ")}
                  </span>
                </Link>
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
      {canCreate && (
        <div className="flex justify-end">
          <Button small variant="dark" icon="plus" onClick={() => setCreating(true)}>
            {t("objects.contacts.new")}
          </Button>
        </div>
      )}
      {section("assigned", assigned)}
      {section("available", available)}
      {opened && (
        <Drawer title={opened.name} onClose={closeContact}>
          {renderContact(opened.id, closeContact)}
        </Drawer>
      )}
      {canCreate && creating && (
        <NewRecordDialog
          object="contacts"
          preset={{ companyId }}
          onClose={() => setCreating(false)}
          onCreated={() => void q.invalidateQueries({ queryKey: [...recordsKey("opportunities"), id, "contacts", "available"] })}
        />
      )}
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
