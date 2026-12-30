import type { JSX } from "@solidjs/web";
import { Show, createMemo } from "solid-js";

import { Glyph, type Icon } from "../foundation/Glyph";
import { CircleAlert, Info, TriangleAlert } from "../icons";

export type BannerTone = "info" | "attn" | "danger";

export interface BannerMessage {
  tone: BannerTone;
  /** One sentence, two at most. */
  text: string;
  /** Another icon than that of the tone, such as a lock. */
  icon?: Icon;
  /** The one thing to do about it: a small button or a link. */
  action?: () => JSX.Element;
}

/** The most urgent first. */
const TONES: readonly BannerTone[] = ["danger", "attn", "info"];
const LOOK: Record<BannerTone, { box: string; icon: Icon; ink: string }> = {
  info: { box: "bg-sunken", icon: Info, ink: "text-ink-2" },
  attn: { box: "bg-attn-soft", icon: TriangleAlert, ink: "text-attn" },
  danger: { box: "bg-danger-soft", icon: CircleAlert, ink: "text-danger" },
};

/**
 * What holds for the whole app or a whole module, across the top of it: it can only be read, a
 * bill is open, it will be away tonight. Of several only the most urgent is shown, because the
 * page begins below it.
 */
export function Banner(props: { messages: readonly BannerMessage[] }): JSX.Element {
  const first = createMemo(() =>
    TONES.map((tone) => props.messages.find((message) => message.tone === tone)).find(
      (message) => message !== undefined,
    ),
  );
  return (
    <div role="status">
      <Show when={first()}>
        {(message) => (
          <div
            class={[
              "flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2 text-small text-ink md:px-7",
              LOOK[message().tone].box,
            ]}
          >
            <p class="flex min-w-0 grow basis-60 items-start gap-2">
              <span class="flex h-lh shrink-0 items-center">
                <Glyph
                  icon={message().icon ?? LOOK[message().tone].icon}
                  class={`size-4 ${LOOK[message().tone].ink}`}
                />
              </span>
              <span class="max-w-prose min-w-0 [overflow-wrap:anywhere]">{message().text}</span>
            </p>
            {message().action?.()}
          </div>
        )}
      </Show>
    </div>
  );
}
