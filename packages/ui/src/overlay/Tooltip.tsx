import * as Kobalte from "@kobalte/core/tooltip";
import type { JSX } from "@solidjs/web";

/**
 * A few words about a control, under the mouse or with the keyboard's focus. A
 * phone has none, so it never holds something a person needs to know.
 *
 *   <Tooltip text={t("…")}>{(trigger) => <button {...trigger}>…</button>}</Tooltip>
 */
export function Tooltip(props: {
  text: string;
  children: (trigger: JSX.ButtonHTMLAttributes<HTMLButtonElement>) => JSX.Element;
}): JSX.Element {
  return (
    <Kobalte.Root placement="top" gutter={6} openDelay={400}>
      <Kobalte.Trigger
        as={(trigger: JSX.ButtonHTMLAttributes<HTMLButtonElement>) => props.children(trigger)}
      />
      <Kobalte.Portal>
        <Kobalte.Content class="z-50 max-w-72 rounded-cell bg-ink px-2 py-1 text-small text-page data-expanded:animate-pop-in data-closed:animate-pop-out">
          {props.text}
        </Kobalte.Content>
      </Kobalte.Portal>
    </Kobalte.Root>
  );
}
