import type { JSX } from "@solidjs/web";

import { samples, type SampleName } from "./samples.en";

/** The name to refer to a part by, and what it is called in the code. */
export function Tag(props: { of: SampleName; class?: string }): JSX.Element {
  return (
    <p data-sample={props.of} class={["text-micro text-ink-2", props.class]}>
      <span class="rounded-cell bg-sunken px-1.5 py-0.5 text-ink">{samples[props.of][0]}</span>{" "}
      <bdi class="font-normal">{samples[props.of][1]}</bdi>
    </p>
  );
}

/** One part with its name above it. */
export function Sample(props: {
  of: SampleName;
  class?: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={["min-w-0", props.class]}>
      <Tag of={props.of} class="mb-2" />
      {props.children}
    </div>
  );
}

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
export const nothing = (): void => undefined;
/** What a form says of its save while nothing is being saved. */
export const idle = { isPending: false, isBlocked: false };
