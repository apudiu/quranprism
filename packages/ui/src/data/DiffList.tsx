import type { JSX } from "@solidjs/web";
import { For, Show, createUniqueId } from "solid-js";

import { useDataText } from "./settings";

export interface Change {
  id: string;
  /** What changed: "Language". */
  label: string;
  /** Text, or `() => <DateText … />`. Nothing where it was or is empty. */
  before?: string | (() => JSX.Element) | null;
  after?: string | (() => JSX.Element) | null;
  /** That it changed may be known, and not from what to what. */
  isHidden?: boolean;
}

/**
 * What changed, from what to what. On the phone the name of the field stands
 * over the two values.
 */
export function DiffList(props: {
  /** What the changes are of, for a screen reader. */
  label: string;
  changes: readonly Change[];
  /** Over the two columns, where Before and After do not fit: "Version 3". */
  beforeLabel?: string;
  afterLabel?: string;
}): JSX.Element {
  const words = useDataText();
  const caption = createUniqueId();
  const row =
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 border-b border-line py-2.5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]";
  return (
    <table role="table" aria-labelledby={caption} class="relative block text-table">
      <caption id={caption} class="sr-only">
        {props.label}
      </caption>
      <thead role="rowgroup" class="block">
        <tr role="row" class={[row, "text-small text-ink-2"]}>
          <th role="columnheader" scope="col" class="text-start font-medium max-md:sr-only">
            {words.field}
          </th>
          <th role="columnheader" scope="col" class="min-w-0 text-start font-medium">
            {props.beforeLabel ?? words.before}
          </th>
          <th role="columnheader" scope="col" class="min-w-0 text-start font-medium">
            {props.afterLabel ?? words.after}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup" class="block">
        <For each={props.changes} keyed={(change) => change.id}>
          {(change) => (
            <tr role="row" class={row}>
              <th
                role="rowheader"
                scope="row"
                class="min-w-0 text-start text-small leading-5.5 font-normal text-ink-2 max-md:col-span-2 max-md:pb-0.5"
              >
                {change().label}
              </th>
              <Show
                when={!change().isHidden}
                fallback={
                  <td role="cell" colspan="2" class="col-span-2 text-ink-2">
                    {words.hiddenChange}
                  </td>
                }
              >
                <Value value={change().before} isOld />
                <Value value={change().after} />
              </Show>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

function Value(props: { value: Change["before"]; isOld?: boolean }): JSX.Element {
  const words = useDataText();
  const isNone = (): boolean => props.value == null || props.value === "";
  return (
    <td
      role="cell"
      class={[
        "min-w-0 [overflow-wrap:anywhere] whitespace-pre-line",
        isNone() ? "text-ink-3" : props.isOld ? "text-ink-2" : "font-semibold",
      ]}
    >
      <Show when={!isNone()} fallback={words.noValue}>
        {typeof props.value === "function" ? props.value() : props.value}
      </Show>
    </td>
  );
}
