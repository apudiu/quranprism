import * as Kobalte from "@kobalte/core/tabs";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { EDGES, useEdges } from "../foundation/edges";

export interface Tab {
  id: string;
  label: string;
  content: () => JSX.Element;
}

/**
 * Tabs inside a dialog or a sheet. On a page the parts have addresses, and
 * TabLinks shows them.
 */
export function Tabs(props: {
  /** What the tabs are of, to a screen reader. */
  label: string;
  items: Tab[];
  /** The id of the open one. */
  value: string;
  onChange: (id: string) => void;
}): JSX.Element {
  const watched = useEdges();
  return (
    <Kobalte.Root value={props.value} onChange={(id) => props.onChange(id)}>
      <Kobalte.List
        ref={watched}
        aria-label={props.label}
        class={`flex gap-6 border-b border-line ${EDGES}`}
      >
        <For each={props.items} keyed={(tab) => tab.id}>
          {(tab) => (
            <Kobalte.Trigger
              value={tab().id}
              class="min-h-11 border-b-2 border-transparent whitespace-nowrap text-ink-2 hover:text-ink focus-visible:outline-offset-[-2px] data-selected:border-brand data-selected:font-semibold data-selected:text-ink"
            >
              {tab().label}
            </Kobalte.Trigger>
          )}
        </For>
      </Kobalte.List>
      <For each={props.items} keyed={(tab) => tab.id}>
        {(tab) => (
          <Kobalte.Content value={tab().id} class="pt-4">
            {tab().content()}
          </Kobalte.Content>
        )}
      </For>
    </Kobalte.Root>
  );
}
