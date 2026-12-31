import {
  addUserToGroup,
  listUsers,
  removeUserFromGroup,
  type GroupView,
  type UserView,
} from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Field, Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { Combobox } from "@qp/ui/form/inputs";
import { Button, PersonName, Section } from "@qp/ui/foundation";
import { Confirm, Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, onCleanup, untrack } from "solid-js";

import { Lists } from "~/components/Lists";
import { useMay, useMe } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";

import { words } from "./messages.en";

const w = createTranslator(words);
const SEARCH_AFTER_MS = 250;
const codes = { membership_not_found: w("notInIt") };

const columns: Column<UserView>[] = [
  {
    id: "name",
    header: w("name"),
    cell: (row) => <PersonName name={row().name} />,
    phone: "title",
  },
  {
    id: "email",
    header: w("email"),
    cell: (row) => <bdi>{row().email}</bdi>,
    width: "w-72",
    phone: "line",
  },
];

/** Who is in a group (ACL-4, ACL-7). For who may see the users; to change it takes group:update. */
export function Members(props: { group: GroupView }): JSX.Element {
  const may = useMay();
  const me = useMe();
  const [isAdding, setAdding] = createSignal(false);
  const [leaving, setLeaving] = createSignal<Pick<UserView, "id" | "name">>();
  const [isAsking, setAsking] = createSignal(false);
  const members = useApiInfiniteQuery<UserView>(() => {
    const group_id = props.group.id;
    return {
      queryKey: ["users", { group: group_id }],
      queryFn: ({ signal, offset }) => listUsers({ limit: 50, offset, group_id }, { signal }),
    };
  });
  const remove = useApiMutation<{ group: string; user: Pick<UserView, "id" | "name"> }, void>({
    mutationFn: ({ group, user }) => removeUserFromGroup(user.id, group),
    permission: "group:update",
    onSuccess: (_, { user }) => showToast(w("takenOut", { name: user.name })),
  });
  return (
    <Section
      title={w("members")}
      action={
        <Show when={may("group:update")}>
          <Button size="small" onClick={() => setAdding(true)}>
            {w("addMember")}
          </Button>
        </Show>
      }
    >
      <Lists>
        <DataTable
          label={w("members")}
          columns={columns}
          rows={members.data}
          query={members}
          rowKey={(user) => user.id}
          rowName={(user) => `${user.name}, ${user.email}`}
          rowHref={(user) => `/users/${user.id}`}
          rowActions={(user) =>
            may("group:update")
              ? [
                  {
                    label: w("takeOut"),
                    danger: true,
                    onSelect: () => {
                      // As it is now: the question stays the same when the list is read again.
                      setLeaving(untrack(() => ({ id: user.id, name: user.name })));
                      setAsking(true);
                    },
                  },
                ]
              : []
          }
          empty={<EmptyState text={w("noMembers")} />}
        />
      </Lists>
      <Dialog open={isAdding()} onOpenChange={setAdding} title={w("addMember")}>
        <AddMember group={props.group} onDone={() => setAdding(false)} />
      </Dialog>
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={w("takeOutTitle", { name: leaving()?.name ?? "", group: props.group.name })}
        text={leaving()?.id === me.data?.id ? w("takeOutSelf") : w("takeOutText")}
        action={w("takeOut")}
        danger
        save={remove}
        codes={codes}
        onConfirm={() => {
          const user = leaving();
          return user ? remove.mutate({ group: props.group.id, user }) : false;
        }}
      />
    </Section>
  );
}

function AddMember(props: { group: GroupView; onDone: () => void }): JSX.Element {
  const [typed, setTyped] = createSignal<string>();
  /** Not with each letter: only what is typed when somebody stops for a moment. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const search = (text: string): void => {
    clearTimeout(timer);
    timer = setTimeout(() => setTyped(text.trim()), text === "" ? 0 : SEARCH_AFTER_MS);
  };
  const found = useApiQuery<{ text: string; users: UserView[] }>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const text = typed();
    return {
      queryKey: ["users", { choose: text }],
      queryFn: async ({ signal }) => ({
        text: text ?? "",
        users: (await listUsers({ limit: 20, email: text || undefined }, { signal })).items ?? [],
      }),
      keepPrevious: true,
      enabled: text !== undefined,
    };
  });
  const add = useApiMutation<{ group: string; user: string }, void>({
    mutationFn: ({ group, user }) => addUserToGroup(user, { group_id: group }),
    permission: "group:update",
    onSuccess: (_, { user }) => {
      const name = untrack(() => found.data?.users.find((one) => one.id === user)?.name);
      props.onDone();
      if (name) showToast(w("added", { name }));
    },
  });
  return (
    <Form
      record={newRecord("membership", props.group.id)}
      save={add}
      onSubmit={(fields) => {
        const user = fields.get("user");
        return typeof user === "string" && add.mutate({ group: props.group.id, user });
      }}
      class="grid gap-4"
    >
      <FormErrors />
      <Field name="user" label={w("email")} hint={w("memberHint")} required>
        {(control) => (
          <Combobox
            {...control}
            label={w("email")}
            choices={(found.data?.users ?? []).map((user) => ({
              value: user.id,
              label: user.email,
              detail: user.name,
            }))}
            choicesFor={found.data?.text}
            hasFailed={found.error !== null}
            onSearch={search}
          />
        )}
      </Field>
      <FormActions>
        <Button onClick={() => props.onDone()}>{w("cancel")}</Button>
        <SubmitButton>{w("add")}</SubmitButton>
      </FormActions>
    </Form>
  );
}
