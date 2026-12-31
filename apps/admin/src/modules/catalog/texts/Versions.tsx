import type { TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DateText, Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { isMade, useTextsOf } from "~/lib/catalog/texts";

import { words } from "./messages.en";

const w = createTranslator(words);

const time = (one: TextVersionView): number => Date.parse(one.released_at ?? one.created_at);

/** The older texts of the same Edition, which this one can be laid beside (ADM-18). */
export function Versions(props: { version: TextVersionView }): JSX.Element {
  const texts = useTextsOf(() => props.version.edition_id);
  const older = createMemo(() =>
    (texts.data ?? [])
      .filter(
        (one) => one.id !== props.version.id && isMade(one) && time(one) <= time(props.version),
      )
      .toSorted((a, b) => time(b) - time(a)),
  );
  return (
    <Show when={isMade(props.version) && older().length > 0}>
      <Section title={w("changes")}>
        <ul>
          <For each={older()}>
            {(one) => (
              <li>
                <AppLink href={`/texts/${props.version.id}/changes?before=${one.id}`}>
                  {w("changesFrom", { version: one.version })}
                </AppLink>{" "}
                {/* Two can have the same number. */}
                <Show when={one.released_at}>
                  {(day) => (
                    <span class="text-small text-ink-2">
                      <DateText value={day()} zone="UTC" />
                    </span>
                  )}
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Section>
    </Show>
  );
}
