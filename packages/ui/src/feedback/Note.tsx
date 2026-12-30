import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Glyph, type Icon } from "../foundation/Glyph";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "../icons";

export type NoteTone = "info" | "success" | "attn" | "danger";

// The one place for these lines: the rule qp/no-bare-note sends everybody here.
/* oxlint-disable qp/no-bare-note */
const LOOK: Record<NoteTone, { box: string; icon: Icon; ink: string }> = {
  info: { box: "border-l-2 border-line pl-3", icon: Info, ink: "text-ink-3" },
  success: { box: "border-l-2 border-brand pl-3", icon: CircleCheck, ink: "text-brand" },
  attn: { box: "border-l-2 border-attn pl-3", icon: TriangleAlert, ink: "text-attn" },
  danger: {
    box: "rounded-control bg-danger-soft px-4 py-3",
    icon: CircleAlert,
    ink: "text-danger",
  },
};
/* oxlint-enable qp/no-bare-note */

/**
 * Something to know where it matters, for as long as it is so. `info` is good to know,
 * `success` is a result that stays on the page (that something was saved is a short message:
 * showToast), `attn` is for what somebody has to do or look at, and `danger` for what failed or
 * cannot be undone. The icon says which, for whoever does not see the colours. Without
 * a tone it is the text alone, for what is a note only at times.
 */
export function Note(props: {
  tone: NoteTone | undefined;
  /** The space around it, and the size of its text. */
  class?: JSX.ClassValue;
  /** Its content is more than sentences, such as a row with an amount at its end. */
  wide?: boolean;
  role?: "alert" | "status" | "group";
  id?: string;
  "aria-labelledby"?: string;
  "aria-live"?: "polite";
  /** For one that takes the focus when it comes. */
  tabindex?: "-1";
  ref?: (el: HTMLDivElement) => void;
  children: JSX.Element;
}): JSX.Element {
  const look = () => props.tone && LOOK[props.tone];
  return (
    <div
      ref={(el) => props.ref?.(el)}
      id={props.id}
      role={props.role}
      aria-labelledby={props["aria-labelledby"]}
      aria-live={props["aria-live"]}
      tabindex={props.tabindex}
      class={["flex items-start gap-3 outline-none", look()?.box, props.class]}
    >
      <Show when={look()}>
        {(it) => (
          // As high as a line of the text, whatever its size.
          <span class="flex h-lh shrink-0 items-center">
            <Glyph icon={it().icon} class={it().ink} />
          </span>
        )}
      </Show>
      <div class={["min-w-0 grow [overflow-wrap:anywhere]", { "max-w-prose": !props.wide }]}>
        {props.children}
      </div>
    </div>
  );
}
