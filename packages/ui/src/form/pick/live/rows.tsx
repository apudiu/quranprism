import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Avatar } from "../../../foundation/Avatar";
import type { Choice } from "../choice";

/** Goes with POPUP: the list scrolls, what stands under it stays. */
export const LIST = "max-h-72 overflow-y-auto overscroll-contain p-1 outline-none";

export const ROW =
  "group flex min-h-11 cursor-pointer items-center gap-3 rounded-cell px-3 py-1.5 outline-none select-none data-highlighted:bg-brand-soft data-disabled:cursor-default data-disabled:text-ink-3 md:min-h-9";

/** What a row says; the part that was looked for is bold. */
export function RowText(props: { choice: Choice; find?: string }): JSX.Element {
  const at = (): number => {
    const find = props.find?.toLocaleLowerCase() ?? "";
    const label = props.choice.label.toLocaleLowerCase();
    return find && label.length === props.choice.label.length ? label.indexOf(find) : -1;
  };
  const end = (): number => at() + (props.find?.length ?? 0);
  return (
    <>
      <Show when={props.choice.isPerson}>
        <Avatar name={props.choice.label} />
      </Show>
      <span class="min-w-0 grow">
        <span dir="auto" class="block [overflow-wrap:anywhere]">
          <Show when={at() >= 0} fallback={props.choice.label}>
            {props.choice.label.slice(0, at())}
            <b class="font-semibold">{props.choice.label.slice(at(), end())}</b>
            {props.choice.label.slice(end())}
          </Show>
        </span>
        <Show when={props.choice.detail}>
          <span class="block text-small [overflow-wrap:anywhere] text-ink-2">
            {props.choice.detail}
          </span>
        </Show>
      </span>
    </>
  );
}
