import type { AuditEntry } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DateText, Definition, DefinitionList, TimeText } from "@qp/ui/foundation";
import { Sheet } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { format } from "~/lib/i18n";

import {
  actionOf,
  actorOf,
  detailOf,
  endingOf,
  hrefOf,
  isChange,
  isEmpty,
  latestOf,
  keyOf,
  purgedText,
  shownOf,
  subjectOf,
  valueText,
  type Change,
} from "./entry-words";
import { words } from "./messages.en";
import { POINTS_TO, type NameOf } from "./names";

const w = createTranslator(words);

/** One entry of the log, beside the list. */
export function Entry(props: {
  entry: AuditEntry | undefined;
  nameOf: NameOf;
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
              <Definition label={w("subject")}>
                <Thing
                  href={hrefOf(entry(), props.nameOf)}
                  name={subjectOf(entry(), props.nameOf)}
                />
              </Definition>
            </Show>
            <For each={shownOf(entry())} keyed={([key]) => key}>
              {(change) => (
                <Definition label={keyOf(change()[0])}>
                  <Value
                    name={change()[0]}
                    value={change()[1]}
                    entry={entry()}
                    nameOf={props.nameOf}
                  />
                </Definition>
              )}
            </For>
          </DefinitionList>
        )}
      </Show>
    </Sheet>
  );
}

function Value(props: {
  name: string;
  value: unknown;
  entry: AuditEntry;
  nameOf: NameOf;
}): JSX.Element {
  const change = (): Change | undefined => (isChange(props.value) ? props.value : undefined);
  /** Something was there before, and something else is there now. */
  const isBoth = (): boolean => {
    const both = change();
    return both !== undefined && !isEmpty(both.from) && !isEmpty(both.to);
  };
  return (
    <Switch fallback={<Plain name={props.name} value={props.value} nameOf={props.nameOf} />}>
      <Match when={props.name === "group_id"}>
        <Thing href={`/groups/${String(props.value)}`} name={detailOf(props.entry)} />
      </Match>
      <Match when={props.name === "tables"}>
        <For each={purgedText(props.value)}>{(line) => <span class="block">{line}</span>}</For>
      </Match>
      <Match when={props.name === "records"}>
        <ul class="grid gap-2">
          <For each={endingOf(props.value)} keyed={(one) => one.id}>
            {(one) => (
              <li>
                <Thing
                  href={props.nameOf(one().id)?.href}
                  name={props.nameOf(one().id)?.name ?? one().source}
                />
                <span class="block text-small text-ink-2">
                  {one().days === 1
                    ? w("leftOne")
                    : w("leftMany", { count: format.number(one().days) })}
                </span>
              </li>
            )}
          </For>
        </ul>
      </Match>
      <Match when={isBoth() && change()}>
        {(both) => (
          <>
            <span class="block">
              <span class="text-small text-ink-2">{w("before")}</span>{" "}
              <Plain name={props.name} value={both().from} nameOf={props.nameOf} />
            </span>
            <span class="block">
              <span class="text-small text-ink-2">{w("now")}</span>{" "}
              <Plain name={props.name} value={both().to} nameOf={props.nameOf} />
            </span>
          </>
        )}
      </Match>
      <Match when={change()}>
        {(one) => (
          <>
            <Plain name={props.name} value={latestOf(one())} nameOf={props.nameOf} />
            <Show when={isEmpty(one().to)}>
              <span class="block text-small text-ink-2">{w("removed")}</span>
            </Show>
          </>
        )}
      </Match>
    </Switch>
  );
}

function Plain(props: { name: string; value: unknown; nameOf: NameOf }): JSX.Element {
  const text = (): string => valueText(props.name, props.value, props.nameOf);
  return (
    <Show
      when={POINTS_TO[props.name] && typeof props.value === "string" && props.value}
      fallback={<bdi class="whitespace-pre-line">{text()}</bdi>}
    >
      {(id) => <Thing href={props.nameOf(id())?.href} name={text()} />}
    </Show>
  );
}

/** A link to what it was about, for who may open it. */
function Thing(props: { href: string | undefined; name: string }): JSX.Element {
  return (
    <AppLink href={props.href ?? ""} otherwise={<bdi>{props.name}</bdi>}>
      <bdi>{props.name}</bdi>
    </AppLink>
  );
}
