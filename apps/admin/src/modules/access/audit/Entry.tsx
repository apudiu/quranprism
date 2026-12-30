import type { AuditEntry } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DateText, Definition, DefinitionList, TimeText } from "@qp/ui/foundation";
import { Sheet } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { AppLink } from "~/components/AppLink";

import { actionOf, actorOf, keyOf } from "./entry-words";
import { words } from "./messages.en";

const w = createTranslator(words);

function asText(value: unknown): string {
  if (value === null || value === "") return w("nothing");
  if (Array.isArray(value)) return value.map(asText).join(", ");
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** One entry of the log, beside the list. */
export function Entry(props: {
  entry: AuditEntry | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nameOfGroup: (id: string) => string | undefined;
}): JSX.Element {
  return (
    <Sheet
      open={props.open && props.entry !== undefined}
      onOpenChange={props.onOpenChange}
      beside={props.entry?.id}
      title={actionOf(props.entry?.action ?? "")}
    >
      <Show when={props.entry}>
        {(entry) => (
          <DefinitionList>
            <Definition label={w("when")}>
              <DateText value={entry().created_at} /> <TimeText value={entry().created_at} />
            </Definition>
            <Definition label={w("who")}>
              <bdi>{actorOf(entry())}</bdi>
              <Show when={entry().actor_name && entry().actor_email}>
                <span class="block text-small text-ink-2">
                  <bdi>{entry().actor_email}</bdi>
                </span>
              </Show>
            </Definition>
            <Show when={entry().subject_id}>
              {(id) => (
                <Definition label={w("subject")}>
                  <Subject
                    type={entry().subject_type}
                    id={id()}
                    name={entry().subject_type === "group" ? props.nameOfGroup(id()) : undefined}
                  />
                </Definition>
              )}
            </Show>
            <For each={shownOf(entry())} keyed={([key]) => key}>
              {(change) => (
                <Definition label={keyOf(change()[0])}>
                  <Show
                    when={change()[0] === "group_id"}
                    fallback={<bdi>{asText(change()[1])}</bdi>}
                  >
                    <Subject
                      type="group"
                      id={asText(change()[1])}
                      name={props.nameOfGroup(asText(change()[1]))}
                    />
                  </Show>
                </Definition>
              )}
            </For>
          </DefinitionList>
        )}
      </Show>
    </Sheet>
  );
}

/** What was changed. The id of a permission is left out where its name stands beside it. */
const shownOf = ({ changes = {} }: AuditEntry): [string, unknown][] =>
  Object.entries(changes).filter(([key]) => !(key === "permission_id" && "permission" in changes));

/** A link to what it was about, for who may open it. What is deleted says so there. */
function Subject(props: { type: string; id: string; name?: string }): JSX.Element {
  const text = (): string =>
    props.name ??
    (props.type === "user" ? w("user") : props.type === "group" ? w("group") : props.type);
  const href = (): string =>
    props.type === "user"
      ? `/users/${props.id}`
      : props.type === "group"
        ? `/groups/${props.id}`
        : "";
  return (
    <AppLink href={href()} otherwise={text()}>
      <bdi>{text()}</bdi>
    </AppLink>
  );
}
