import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { onDemand } from "../overlay/on-demand";

/**
 * A round button at the bottom right, once somebody is more than two screens down. For pages
 * that get long: lists, and pages of parts. Not for a form, where the bar with Save stands;
 * as long as a bar is there, it makes way. Loaded once the page is live.
 */
export function BackToTop(props: {
  /** What it does, for a screen reader and under the mouse. */
  label: string;
}): JSX.Element {
  const [live] = onDemand(() => import("./live/back-to-top"));
  return (
    <Show when={live()} keyed>
      {({ TopButton }) => <TopButton label={props.label} />}
    </Show>
  );
}
