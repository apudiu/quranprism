import type { JSX } from "@solidjs/web";

import { Glyph, type Icon } from "./Glyph";

export type Tone = "plain" | "attn" | "danger";

const TONES: Record<Tone, string> = {
  // No background: what is as it should be stays quiet.
  plain: "text-ink-2",
  attn: "bg-attn-soft px-1.5 text-attn",
  danger: "bg-danger-soft px-1.5 text-danger",
};

/** The only badge for a status. Always a word: colour says nothing by itself. */
export function Badge(props: { tone?: Tone; icon?: Icon; children: JSX.Element }): JSX.Element {
  return (
    <span
      class={[
        "inline-flex items-center gap-1 rounded-cell py-0.5 text-small font-medium",
        TONES[props.tone ?? "plain"],
      ]}
    >
      <Glyph icon={props.icon} class="size-4" />
      {props.children}
    </span>
  );
}
