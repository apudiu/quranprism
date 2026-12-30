import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo } from "solid-js";

import { useUi } from "../provider";
import { onDemand } from "./on-demand";
import { currentOpener } from "./opener";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One or two sentences under the title, read out when it opens. */
  description?: string;
  /** The buttons, which stay in sight. A form puts its own there with FormActions. */
  footer?: JSX.Element;
  /**
   * It cannot be left while a form in it is being saved, because the answer has to
   * be seen. Escape and the cross then say so, and offer only to stay.
   */
  staysWhileSaving?: boolean;
  /** Only read while it is open. */
  children: JSX.Element;
}

/** What Dialog and Sheet do before their part is loaded. */
export function whileOpen<T>(
  props: {
    readonly open: boolean;
    readonly beside?: string;
    onOpenChange: (open: boolean) => void;
  },
  load: () => Promise<T>,
): readonly [() => T | undefined, () => HTMLElement | null] {
  const ui = useUi();
  const [live, getLive] = onDemand(load);
  let opener: HTMLElement | null = null;
  // Once for each time it opens: `open` may be worked out from more than that.
  createEffect(
    createMemo(() => props.open),
    (open) => {
      if (!open) return;
      opener = currentOpener();
      void getLive().then((part) => {
        // No connection: closed again, so that the next press is a new try.
        if (!part) props.onOpenChange(false);
      });
      return ui.onLayer?.();
    },
  );
  // Another row of the list beside it was pressed: that one gets the focus back.
  createEffect(
    () => (props.open ? props.beside : undefined),
    (about) => {
      const el = about === undefined ? null : currentOpener();
      if (el && !el.closest("[role=dialog], [role=alertdialog]")) opener = el;
    },
  );
  return [live, () => opener];
}

/**
 * For something short with one purpose; more than about six fields is a page. On
 * the phone it fills the screen. Escape, the cross and a press beside it close
 * it. Once something was typed a press beside it does nothing, and the other two
 * ask first. Setting `open` to false closes it without a question.
 */
export function Dialog(props: DialogProps & { wide?: boolean }): JSX.Element {
  const [live, opener] = whileOpen(props, () => import("./live/dialog"));
  return (
    <Show when={live()} keyed>
      {({ DialogBox }) => (
        <DialogBox {...props} shape={props.wide ? "wide" : "dialog"} opener={opener} />
      )}
    </Show>
  );
}

/**
 * For details beside the page: at the right on the desktop, from below on the phone.
 *
 * `beside` is for a list whose rows are looked at one after another. It says which row
 * this is, such as its id. On the desktop the list then stays bright and in use, a press
 * on it does not close the sheet, and another `beside` shows the next row in its place.
 */
export function Sheet(props: DialogProps & { beside?: string }): JSX.Element {
  const [live, opener] = whileOpen(props, () => import("./live/dialog"));
  return (
    <Show when={live()} keyed>
      {({ DialogBox }) => <DialogBox {...props} shape="sheet" opener={opener} />}
    </Show>
  );
}
