import {
  addUserToGroup,
  listGroups,
  removeUserFromGroup,
  type GroupView,
  type UserView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Field, Form, FormActions, FormErrors, Select, SubmitButton, newRecord } from "@qp/ui/form";
import { Button, Section } from "@qp/ui/foundation";
import { Confirm, Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Loaded } from "~/components/Loaded";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { words } from "./messages.en";

const w = createTranslator(words);
const codes = { membership_not_found: w("notInIt") };

/**
 * The groups somebody is in. The API names them, and a change needs the id: that comes from the
 * list of groups, so only who may see that list can change something here.
 */
export function Memberships(props: { user: UserView; isMe: boolean }): JSX.Element {
  const may = useMay();
  const mayChange = (): boolean => may("group:update") && may("group:view");
  const [isAdding, setAdding] = createSignal(false);
  const [leaving, setLeaving] = createSignal<Pick<GroupView, "id" | "name">>();
  const [isAsking, setAsking] = createSignal(false);
  const all = useApiQuery<GroupView[]>(() => ({
    queryKey: ["groups", "all"],
    queryFn: ({ signal }) =>
      allOf((offset) => listGroups({ limit: LARGEST_PAGE, offset }, { signal })),
    enabled: may("group:view"),
  }));
  const names = (): readonly string[] => props.user.groups ?? [];
  const groupOf = (name: string): GroupView | undefined => all.data?.find((g) => g.name === name);
  const others = createMemo(() => all.data?.filter((g) => !names().includes(g.name)));

  const add = useApiMutation<{ user: string; group: GroupView }, void>({
    mutationFn: ({ user, group }) => addUserToGroup(user, { group_id: group.id }),
    permission: "group:update",
    onSuccess: (_, { group }) => {
      setAdding(false);
      showToast(w("added", { group: group.name }));
    },
  });
  const remove = useApiMutation<{ user: string; group: Pick<GroupView, "id" | "name"> }, void>({
    mutationFn: ({ user, group }) => removeUserFromGroup(user, group.id),
    // By its id: when it is called otherwise by now, the question is not the one that was answered.
    record: () => all.data?.find((group) => group.id === leaving()?.id),
    permission: "group:update",
    onSuccess: (_, { group }) => showToast(w("takenOut", { group: group.name })),
  });

  return (
    <Section
      title={w("groups")}
      action={
        <Show when={mayChange()}>
          <Button size="small" onClick={() => setAdding(true)}>
            {w("addToGroup")}
          </Button>
        </Show>
      }
    >
      <Show when={names().length > 0} fallback={<p class="text-ink-2">{w("noGroups")}</p>}>
        <ul class="border-t border-line">
          <For each={names()}>
            {(name) => (
              <li class="flex min-h-12 items-center justify-between gap-4 border-b border-line md:min-h-10.5">
                <Show when={groupOf(name)} fallback={<bdi>{name}</bdi>}>
                  {(group) => (
                    <AppLink href={`/groups/${group().id}`} otherwise={name}>
                      <bdi>{name}</bdi>
                    </AppLink>
                  )}
                </Show>
                <Show when={mayChange() && groupOf(name)}>
                  {(group) => (
                    <Button
                      size="small"
                      variant="quiet"
                      aria-label={w("takeOutOf", { group: name })}
                      onClick={() => {
                        setLeaving(untrack(() => ({ id: group().id, name: group().name })));
                        setAsking(true);
                      }}
                    >
                      {w("takeOut")}
                    </Button>
                  )}
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Dialog open={isAdding()} onOpenChange={setAdding} title={w("addToGroup")}>
        <Loaded query={all}>
          {() => (
            <Show when={(others()?.length ?? 0) > 0} fallback={<p>{w("inAll")}</p>}>
              <Form
                record={newRecord("membership", props.user.id)}
                save={add}
                onSubmit={(fields) => {
                  const group = others()?.find((g) => g.id === fields.get("group"));
                  return group ? add.mutate({ user: props.user.id, group }) : false;
                }}
                class="grid gap-4"
              >
                <FormErrors />
                <Field name="group" label={w("group")} required>
                  {(control) => (
                    <Select
                      {...control}
                      placeholder={w("chooseGroup")}
                      options={(others() ?? []).map((g) => ({ value: g.id, label: g.name }))}
                    />
                  )}
                </Field>
                <FormActions>
                  <Button onClick={() => setAdding(false)}>{w("cancel")}</Button>
                  <SubmitButton>{w("add")}</SubmitButton>
                </FormActions>
              </Form>
            </Show>
          )}
        </Loaded>
      </Dialog>
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={w("takeOutTitle", { name: props.user.name, group: leaving()?.name ?? "" })}
        text={props.isMe ? w("takeOutSelf") : w("takeOutText")}
        action={w("takeOut")}
        danger
        save={remove}
        codes={codes}
        onConfirm={() => {
          const group = leaving();
          return group ? remove.mutate({ user: props.user.id, group }) : false;
        }}
      />
    </Section>
  );
}
