import {
  addGroupPermission,
  listPermissions,
  removeGroupPermission,
  type GroupView,
  type PermissionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Switch } from "@qp/ui/form";
import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Loaded } from "~/components/Loaded";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { words } from "./messages.en";

const w = createTranslator(words);
const codes = { permission_link_not_found: w("linkGone") };

/** "audit_log" as "Audit log": the API adds subjects with every module, and names them so. */
const spoken = (subject: string): string =>
  subject.charAt(0).toUpperCase() + subject.slice(1).replaceAll("_", " ");

const bySubject = (all: readonly PermissionView[]): [string, PermissionView[]][] => [
  ...Map.groupBy(all, (one) => one.subject),
];

/**
 * What a group allows. Each one is a switch that works at once (DESIGN.md 9.9): they do not
 * depend on each other, and the API takes them one by one.
 */
export function Permissions(props: { group: GroupView; onFailed: () => void }): JSX.Element {
  const may = useMay();
  /** The switches go when the permission does, and this one with them before it could say why. */
  const [refused, setRefused] = createSignal<{ group: string; error: Error }>();
  // Those who may not see the catalogue, or not change the group, get the names of what is allowed.
  return (
    <Show
      when={may("permission:view") && may("group:update")}
      fallback={
        <>
          <Show when={refused()?.group === props.group.id && refused()}>
            {(one) => (
              <div class="mb-3">
                <ErrorNotice message={w("notSaved")} error={one().error} codes={codes} />
              </div>
            )}
          </Show>
          <Allowed names={props.group.permissions ?? []} />
        </>
      }
    >
      <Catalogue
        group={props.group}
        onFailed={props.onFailed}
        onRefused={(error) => setRefused(error && { group: props.group.id, error })}
      />
    </Show>
  );
}

function Allowed(props: { names: readonly string[] }): JSX.Element {
  return (
    <>
      <p class="mb-3 text-ink-2">{w("noCatalog")}</p>
      <Show when={props.names.length > 0} fallback={<p>{w("allowsNothing")}</p>}>
        <ul class="border-t border-line">
          <For each={props.names}>
            {(name) => (
              <li class="border-b border-line py-2.5">
                <bdi>{name}</bdi>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}

interface Watched {
  group: GroupView;
  onFailed: () => void;
  /** Why the last change was not saved; undefined with the next one. */
  onRefused: (error: Error | undefined) => void;
}

function Catalogue(props: Watched): JSX.Element {
  const permissions = useApiQuery<PermissionView[]>(() => ({
    queryKey: ["permissions"],
    queryFn: ({ signal }) =>
      allOf((offset) => listPermissions({ limit: LARGEST_PAGE, offset }, { signal })),
  }));
  return (
    <Loaded query={permissions}>
      {(all) => (
        <div class="grid grid-cols-1 gap-6">
          <For each={bySubject(all())} keyed={([subject]) => subject}>
            {(entry) => (
              <div>
                <h3 class="font-semibold">{spoken(entry()[0])}</h3>
                <ul class="mt-2 border-t border-line">
                  <For each={entry()[1]} keyed={(one) => one.id}>
                    {(one) => (
                      <li class="border-b border-line py-2.5">
                        <OnePermission
                          permission={one()}
                          group={props.group}
                          onFailed={props.onFailed}
                          onRefused={props.onRefused}
                        />
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            )}
          </For>
        </div>
      )}
    </Loaded>
  );
}

function OnePermission(props: Watched & { permission: PermissionView }): JSX.Element {
  const isOn = createMemo(() => (props.group.permissions ?? []).includes(props.permission.name));
  /** Until the group was read again: before that the switch would jump back for a moment. */
  const [isSettling, setSettling] = createSignal(false);
  const save = useApiMutation<{ on: boolean; group: string; permission: string }, void>({
    mutationFn: ({ on, group, permission }) =>
      on
        ? addGroupPermission(group, { permission_id: permission })
        : removeGroupPermission(group, permission),
    // Without `record`: two switches pressed after each other are both meant.
    invalidates: ({ group }) => [["groups", group]],
    permission: "group:update",
  });
  createEffect(
    () => save.error,
    (error) => {
      if (error) props.onRefused(error);
    },
  );
  const change = async (on: boolean): Promise<void> => {
    props.onRefused(undefined);
    setSettling(true);
    const isSaved = await save.mutate({
      on,
      group: props.group.id,
      permission: props.permission.id,
    });
    if (isSaved) await save.settled();
    // Somebody else may have been quicker.
    else props.onFailed();
    setSettling(false);
  };
  return (
    <Switch
      label={props.permission.description ?? props.permission.name}
      hint={props.permission.name}
      checked={isOn()}
      busy={isSettling()}
      onChange={(on) => void change(on)}
      problem={
        <Show when={save.error}>
          {(error) => <ErrorNotice message={w("notSaved")} error={error()} codes={codes} />}
        </Show>
      }
    />
  );
}
