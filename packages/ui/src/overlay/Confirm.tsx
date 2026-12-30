import type { JSX } from "@solidjs/web";
import { Show, untrack } from "solid-js";

import type { FormCodes, FormSave } from "../form/base/context";
import { whileOpen } from "./Dialog";

export interface ConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the thing: "Lock December 2026?" */
  title: string;
  /** What happens then, and whether it can be undone. */
  text: string;
  /**
   * The verb of the button that led here: "Lock pay run". undefined where nothing
   * can be done now: there is only the button to go back.
   */
  action: string | undefined;
  /** Takes something away. */
  danger?: boolean;
  /**
   * What the person has to type first, such as the month or an employee's code.
   * Only for what cannot be undone.
   */
  typed?: string;
  /**
   * What has to be ticked or written first, as the fields of a form: a tick, a
   * reason. They are checked before onConfirm gets them.
   */
  fields?: () => JSX.Element;
  /** Finds mistakes in the fields, by their names; as a Form does. */
  check?: (fields: FormData) => Record<string, string | undefined>;
  /** Instead of the word for Cancel. */
  cancel?: string;
  /** The result of useApiMutation: keeps the box open while it runs, and shows its error. */
  save?: FormSave;
  /** The API's codes in this screen's words. */
  codes?: FormCodes;
  /**
   * Closes the box, unless it answers false. With `save` only when it answers
   * true, as mutate() does: what went wrong has to be seen.
   */
  onConfirm: (fields: FormData) => unknown;
}

/**
 * Asks before something that is hard to take back. The focus starts on Cancel,
 * Escape cancels, and a press beside it does nothing.
 */
export function Confirm(props: ConfirmProps): JSX.Element {
  const [live, opener] = whileOpen(props, async () => {
    const { ConfirmBox } = await import("./live/confirm");
    // Whoever has fields has this already; the others need not load it.
    return { ConfirmBox, form: untrack(() => props.fields) ? await import("../form") : undefined };
  });
  return (
    <Show when={live()} keyed>
      {({ ConfirmBox, form }) => <ConfirmBox {...props} form={form} opener={opener} />}
    </Show>
  );
}
