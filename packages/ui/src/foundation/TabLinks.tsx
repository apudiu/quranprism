import type { JSX } from "@solidjs/web";
import { For, createEffect } from "solid-js";

import { EDGES, FADE, useEdges } from "./edges";

/**
 * Parts of a page that have their own address: real links, so that one can be
 * opened in a new tab and Back works. Inside a dialog use Tabs.
 */
export function TabLinks(props: {
  /** What the links are for, to a screen reader. */
  label: string;
  items: { label: string; href: string }[];
  /** The href of the open one. */
  current: string;
}): JSX.Element {
  let nav: HTMLElement | undefined;
  const watched = useEdges();
  // With many tabs, or large ones, the open one may be out of sight. Only the row
  // moves, and never the page.
  createEffect(
    () => props.current,
    () => {
      const open = nav?.querySelector<HTMLElement>("[aria-current]");
      if (!nav || !open) return;
      const [row, tab] = [nav.getBoundingClientRect(), open.getBoundingClientRect()];
      // Not under the edge that fades, unless it is the last.
      if (tab.left < row.left + FADE) nav.scrollLeft += tab.left - row.left - FADE;
      else if (tab.right > row.right - FADE) nav.scrollLeft += tab.right - row.right + FADE;
    },
  );
  return (
    <nav
      ref={[(el) => (nav = el), watched]}
      aria-label={props.label}
      class={`border-b border-line ${EDGES}`}
    >
      <ul class="flex w-max gap-6">
        <For each={props.items} keyed={(item) => item.href}>
          {(item) => (
            <li>
              <a
                href={item().href}
                aria-current={item().href === props.current ? "page" : undefined}
                class={[
                  // The ring inside: the scroll box would cut it off.
                  "flex min-h-11 items-center border-b-2 whitespace-nowrap focus-visible:outline-offset-[-2px]",
                  item().href === props.current
                    ? "border-brand font-semibold text-ink"
                    : "border-transparent text-ink-2 hover:text-ink",
                ]}
              >
                {item().label}
              </a>
            </li>
          )}
        </For>
      </ul>
    </nav>
  );
}
