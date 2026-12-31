import { Button, type ButtonVariant } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { useCanOpen } from "~/lib/navigation";

/**
 * A link to a page that this person may not be able to open. It is there only when it
 * leads somewhere; `otherwise` stands in its place, such as the name without a link.
 */
export function AppLink(props: {
  href: string;
  /** Looks like a button of this kind, instead of a link in the text. */
  button?: ButtonVariant;
  /** It stands after or between words, where the colour alone is too close to them (WCAG 1.4.1): underlined. */
  inText?: boolean;
  class?: string;
  otherwise?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const canOpen = useCanOpen();
  return (
    <Show
      when={canOpen(props.href)}
      // Not while nobody knows: a sentence that turns into a link would flicker.
      fallback={<Show when={canOpen(props.href) === false}>{props.otherwise}</Show>}
    >
      <Show
        when={props.button}
        fallback={
          <a
            href={props.href}
            class={[
              "touch-target font-semibold text-brand underline-offset-2",
              props.inText ? "underline" : "hover:underline",
              props.class,
            ]}
          >
            {props.children}
          </a>
        }
      >
        {(variant) => (
          <Button href={props.href} variant={variant()} class={props.class}>
            {props.children}
          </Button>
        )}
      </Show>
    </Show>
  );
}
