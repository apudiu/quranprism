import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

/** What opens a row of a list: its name, in the colour of text. Green links stand in sentences. */
export const OPENS_ROW = "touch-target text-start font-semibold underline-offset-2 hover:underline";

/**
 * A person, in Latin or Bangla letters. In a narrow place the name is cut after
 * at least 12 characters and is whole in its title; the code never is. In a list
 * on the phone it takes two lines, because there is no title to point at, and the
 * code goes under it where both do not fit.
 */
export function PersonName(props: { name: string; code?: string; href?: string }): JSX.Element {
  const isLong = (): boolean => props.name.length > 12;
  // At 1.5 the marks above and below Bangla letters are not cut off.
  const name = (): string =>
    `truncate leading-normal font-semibold ${isLong() ? "min-w-[12ch]" : "shrink-0"} max-md:group-data-list/table:line-clamp-2 max-md:group-data-list/table:min-w-0 max-md:group-data-list/table:shrink max-md:group-data-list/table:whitespace-normal`;
  return (
    <span class="inline-flex max-w-full min-w-0 items-baseline gap-x-1.5 max-md:group-data-list/table:flex-wrap">
      <Show
        when={props.href}
        fallback={
          <span dir="auto" title={props.name} class={name()}>
            {props.name}
          </span>
        }
      >
        {(href) => (
          // The press area stands around the link, and what cuts the name cuts that too.
          <a
            href={href()}
            title={props.name}
            class={[
              "touch-target flex hover:underline",
              isLong() ? "min-w-[12ch] max-md:group-data-list/table:min-w-0" : "min-w-0",
            ]}
          >
            <span dir="auto" class={name()}>
              {props.name}
            </span>
          </a>
        )}
      </Show>
      <Show when={props.code}>
        <span class="figures shrink-0 font-normal text-ink-2">{props.code}</span>
      </Show>
    </span>
  );
}
