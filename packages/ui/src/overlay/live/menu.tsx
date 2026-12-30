import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import type { JSX } from "@solidjs/web";
import { For, createEffect } from "solid-js";

import { Glyph } from "../../foundation/Glyph";
import type { MenuItem, MenuStart } from "../Menu";
import { POPUP } from "./popup";

const ITEM =
  "flex min-h-11 w-full items-center gap-3 rounded-cell px-3 text-body outline-none select-none data-highlighted:bg-brand-soft data-disabled:text-ink-3 md:min-h-9 md:text-table";

const href = (item: MenuItem): string | undefined => (item.disabled ? undefined : item.href);

export function MenuList(props: {
  id: string;
  label: string;
  items: MenuItem[];
  start: MenuStart | null;
  anchor: () => HTMLElement | undefined;
  onClose: () => void;
}): JSX.Element {
  let list: HTMLElement | undefined;

  // What Kobalte does for its own button only, or for a modal menu.
  createEffect(
    () => props.start,
    (start, before) => {
      if (start === null) {
        if (!before) return;
        // Unless the person pressed somewhere else, and it is there by now.
        const at = document.activeElement;
        if (!at || at === document.body || list?.contains(at)) {
          props.anchor()?.focus({ preventScroll: true });
        }
        return;
      }
      // Kobalte puts it on the list, a moment after the list is there.
      if (start === "none") return;
      let frame = 0;
      const enter = (): void => {
        if (!list?.contains(document.activeElement)) {
          frame = requestAnimationFrame(enter);
          return;
        }
        const items = list.querySelectorAll<HTMLElement>("[role=menuitem]:not([data-disabled])");
        items[start === "first" ? 0 : items.length - 1]?.focus({ preventScroll: true });
      };
      frame = requestAnimationFrame(enter);
      return () => cancelAnimationFrame(frame);
    },
  );

  return (
    <DropdownMenu.Root
      open={props.start !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      getAnchorRect={() => props.anchor()?.getBoundingClientRect()}
      placement="bottom-end"
      // Modal, it would hide the page from a screen reader and still leave its
      // links in the order of the Tab key.
      modal={false}
      gutter={4}
    >
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={(el: HTMLElement) => {
            list = el;
          }}
          id={props.id}
          aria-label={props.label}
          class={[POPUP, "max-w-[calc(100vw-1rem)] min-w-48 p-1"]}
          onInteractOutside={(e) => {
            // The button closes it itself.
            if (props.anchor()?.contains(e.target as Node)) e.preventDefault();
          }}
        >
          <For each={props.items} keyed={(item) => item.id ?? item.label}>
            {(item) => (
              <DropdownMenu.Item
                // Not a link while it is disabled: that would still lead there.
                as={href(item()) ? "a" : "div"}
                {...(href(item()) ? { href: href(item()) } : {})}
                class={[ITEM, { "text-danger": item().danger && !item().disabled }]}
                disabled={item().disabled}
                onSelect={() => item().onSelect?.()}
              >
                <Glyph icon={item().icon} class="size-4.5" />
                {item().label}
              </DropdownMenu.Item>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
