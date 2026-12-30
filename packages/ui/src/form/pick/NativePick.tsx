import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, omit, untrack } from "solid-js";

import { ChevronDown } from "../../icons";
import { onDemand } from "../../overlay/on-demand";
import type { Choice } from "./choice";

export type PickProps = Omit<
  JSX.SelectHTMLAttributes<HTMLSelectElement>,
  "value" | "children" | "ref"
> & {
  /** An option without a value is none. Without a label either, it is not offered. */
  options: Choice[];
  /** What is chosen at first. */
  start: string;
  /** What is chosen now. */
  now: string;
  ref?: (el: HTMLSelectElement) => void;
};

/**
 * One of a list. The browser's own `<select>` is there first, so it works before the
 * page is live. Then a list in our look takes its place, with a search from 8 choices
 * on, and the `<select>` stays behind it, out of sight: it is what the form reads.
 * Every page with a form carries this file, so what only the list needs is in ListBox.
 */
export function NativePick(props: PickProps): JSX.Element {
  const rest = omit(props, "options", "start", "now", "ref", "id", "class", "onChange");
  const [live] = onDemand(() => import("./live/ListBox"));
  let select: HTMLSelectElement | undefined;
  /** While the browser shows its own list, nothing is put in its place. */
  const [isInUse, setInUse] = createSignal(false);
  const box = createMemo<ReturnType<typeof live>>(
    (before) => before ?? (isInUse() ? undefined : live()),
  );

  return (
    <div class="relative">
      <select
        {...rest}
        ref={(el) => {
          select = el;
          props.ref?.(el);
        }}
        id={box() ? undefined : props.id}
        tabindex={box() ? -1 : undefined}
        aria-hidden={box() ? "true" : undefined}
        class={
          box()
            ? "pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
            : [props.class, "appearance-none truncate pr-10"]
        }
        onMouseDown={() => setInUse(true)}
        onKeyDown={() => setInUse(true)}
        onBlur={() => setInUse(false)}
        onChange={(e) => {
          setInUse(false);
          if (typeof props.onChange === "function") props.onChange(e);
        }}
      >
        <For each={props.options} keyed={(option) => option.value}>
          {(option) => (
            <option
              value={option().value}
              disabled={option().disabled}
              defaultSelected={option().value === props.start}
            >
              {option().label}
            </option>
          )}
        </For>
      </select>
      <Show
        when={box()}
        keyed
        fallback={
          <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-2">
            <ChevronDown class="size-4.5" />
          </span>
        }
      >
        {({ ListBox }) => <ListBox pick={props} field={untrack(() => select)!} />}
      </Show>
    </div>
  );
}
