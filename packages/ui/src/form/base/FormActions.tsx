import { Portal, type JSX } from "@solidjs/web";
import { Show, useContext } from "solid-js";

import { DialogFoot } from "../../overlay/foot";

/**
 * The buttons at the end of a form, the one that sends it last. In a Dialog or a
 * Sheet they stand in its foot and stay in sight, however long the form is.
 */
export function FormActions(props: { children: JSX.Element }): JSX.Element {
  const foot = useContext(DialogFoot);
  return (
    <Show
      when={foot}
      fallback={
        <div class="flex flex-col-reverse gap-2 md:flex-row md:justify-end">{props.children}</div>
      }
    >
      <Show when={foot?.()}>{(mount) => <Portal mount={mount()}>{props.children}</Portal>}</Show>
    </Show>
  );
}
