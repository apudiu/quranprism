import type { Icon } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

/** What an entry of a menu looks like, a link or a button. */
export const ENTRY =
  // The ring inside: the box this scrolls in would cut it off.
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start focus-visible:outline-offset-[-2px] lg:min-h-9";

/** One place to go to: an icon and its name. */
export function NavLink(props: {
  href: string;
  icon?: Icon;
  current?: "page" | "true";
  children: string;
}): JSX.Element {
  return (
    <a
      href={props.href}
      aria-current={props.current}
      class={[
        ENTRY,
        props.current
          ? "bg-brand-soft font-semibold text-ink"
          : "text-ink-2 hover:bg-sunken hover:text-ink",
      ]}
    >
      <Show when={props.icon} keyed>
        {(Drawing) => <Drawing class={props.current ? "text-brand" : undefined} />}
      </Show>
      <span class="min-w-0 grow">{props.children}</span>
    </a>
  );
}
