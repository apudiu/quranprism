import * as Kobalte from "@kobalte/core/popover";
import type { JSX } from "@solidjs/web";

import type { PopoverProps } from "../Popover";
import { POPUP } from "./popup";

export function PopoverBox(
  props: PopoverProps & { opener: () => HTMLElement | null },
): JSX.Element {
  /** Left by pressing elsewhere: the focus is where the person put it. */
  let pressedElsewhere = false;
  return (
    <Kobalte.Root
      open={props.open}
      onOpenChange={(open) => props.onOpenChange(open)}
      anchorRef={() => props.anchor()}
      placement="bottom-start"
      gutter={4}
    >
      <Kobalte.Portal>
        <Kobalte.Content
          id={props.id}
          aria-label={props.label}
          class={[POPUP, "max-w-[calc(100vw-1rem)] p-3"]}
          onOpenAutoFocus={() => {
            pressedElsewhere = false;
          }}
          onInteractOutside={(e) => {
            if (props.anchor()?.contains(e.target as Node)) e.preventDefault();
            else pressedElsewhere = true;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (!pressedElsewhere) props.opener()?.focus({ preventScroll: true });
          }}
        >
          {props.children}
        </Kobalte.Content>
      </Kobalte.Portal>
    </Kobalte.Root>
  );
}
