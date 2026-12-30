import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { whileOpen } from "./Dialog";

export interface PopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opened it, or the field it belongs to: it stands under this. */
  anchor: () => HTMLElement | undefined;
  /** What it is, for a screen reader. */
  label: string;
  /** For aria-controls on the button. */
  id?: string;
  /** Only read while it is open. */
  children: JSX.Element;
}

/**
 * A small box beside a control, such as a calendar. The button is the caller's:
 * it carries aria-haspopup="dialog" and aria-expanded, and gets the focus back.
 * A press on the anchor does not close it, so that the button can.
 */
export function Popover(props: PopoverProps): JSX.Element {
  const [live, opener] = whileOpen(props, () => import("./live/popover"));
  return (
    <Show when={live()} keyed>
      {({ PopoverBox }) => <PopoverBox {...props} opener={opener} />}
    </Show>
  );
}
