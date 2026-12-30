import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Glyph, type Icon } from "../foundation/Glyph";
import { Clock, Lock } from "../icons";

/**
 * Nothing to show, which is not an error: one sentence that says what belongs
 * here, and the first thing to do. Also for "nothing matches these filters".
 */
export function EmptyState(props: { text: string; action?: JSX.Element }): JSX.Element {
  return (
    <div class="border-y border-line py-8 text-center">
      <p class="mx-auto max-w-prose text-ink-2">{props.text}</p>
      <Show when={props.action}>
        {(action) => <div class="mt-4 flex justify-center">{action()}</div>}
      </Show>
    </div>
  );
}

/** A page, or a part of one, that is not there for this person or not yet. */
function Instead(props: {
  icon?: Icon;
  text: string;
  detail?: string;
  live?: boolean;
  action?: JSX.Element;
}): JSX.Element {
  return (
    <div role={props.live ? "status" : undefined} class="mt-6 flex items-start gap-3">
      <Glyph icon={props.icon} class="mt-0.5 text-ink-3" />
      <div class="min-w-0">
        <p class="max-w-prose">{props.text}</p>
        <Show when={props.detail}>
          <p class="mt-1 max-w-prose text-small text-ink-2">{props.detail}</p>
        </Show>
        <Show when={props.action}>{(action) => <div class="mt-4">{action()}</div>}</Show>
      </div>
    </div>
  );
}

interface StateProps {
  text: string;
  detail?: string;
  /** Usually a link back. */
  action?: JSX.Element;
}

/** The person may not open this page. It asked the API for nothing. */
export const NoAccess = (props: StateProps): JSX.Element => <Instead icon={Lock} {...props} />;

/** Not there, or not for this person: the API does not say which. */
export const NotFound = (props: StateProps): JSX.Element => <Instead {...props} />;

/** Still being made, such as a recording that is worked on. The page opens by itself. */
export const NotReady = (props: StateProps): JSX.Element => (
  <Instead icon={Clock} live {...props} />
);
