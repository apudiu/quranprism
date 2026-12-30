import type { JSX } from "@solidjs/web";
import { Show, createMemo, createUniqueId } from "solid-js";

import { Skeleton } from "../feedback/Skeleton";

/** A part of a page with its own heading. Lines divide a page, not cards. */
export function Section(props: {
  title: string;
  /** One small button or link beside the heading. */
  action?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const id = createUniqueId();
  return (
    <section aria-labelledby={id} class="mt-8">
      {/* Where a word of the heading would break, what stands beside it goes under it. */}
      <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 md:min-h-8">
        <h2 id={id} class="min-w-[min(100%,8rem)] flex-1 text-heading [overflow-wrap:break-word]">
          {props.title}
        </h2>
        {props.action}
      </div>
      <div class="mt-2">{props.children}</div>
    </section>
  );
}

/**
 * Names and values: beside each other on the desktop, under each other on the
 * phone. Its children are Definitions.
 */
export function DefinitionList(props: { children: JSX.Element }): JSX.Element {
  return <dl class="border-t border-line">{props.children}</dl>;
}

/**
 * One name and its value. Leave out what the reader may not see, with Show
 * around it; never give it empty. Its place is kept while the value is
 * undefined, which is how one that is loading looks: `{person.data && ...}`.
 *
 * The value is a child, not a property of a list, so that it stays the same
 * element when the record is read again: a link in it keeps the focus.
 */
export function Definition(props: { label: string; children: JSX.Element }): JSX.Element {
  const value = createMemo(() => props.children);
  return (
    <div class="border-b border-line py-2.5 md:grid md:grid-cols-[minmax(0,14rem)_minmax(40%,1fr)] md:gap-4">
      <dt class="text-small leading-6 text-ink-2">{props.label}</dt>
      <dd class="min-w-0 [overflow-wrap:anywhere]">
        <Show when={value() !== undefined} fallback={<Skeleton class="my-1 w-40" />}>
          {value()}
        </Show>
      </dd>
    </div>
  );
}
