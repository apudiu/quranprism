import type { JSX } from "@solidjs/web";
import { Show, type Component } from "solid-js";

/** An icon from @qp/ui/icons. */
export type Icon = Component<{ class?: string }>;

/** An icon that came as a prop, or nothing. */
export function Glyph(props: { icon: Icon | undefined; class?: string }): JSX.Element {
  return (
    <Show when={props.icon} keyed>
      {(Drawing) => <Drawing class={props.class} />}
    </Show>
  );
}
