import { focusHeading } from "@qp/app/focus";
import { createEffect, type Accessor } from "solid-js";

/**
 * A page that goes on from step to step at one address: what was pressed goes with its step, so the
 * heading takes the focus, and says what the next one is. undefined while it is not known yet.
 */
export function useHeadingAt(step: Accessor<string | undefined>): void {
  let last: string | undefined;
  createEffect(step, (now) => {
    if (last !== undefined && now !== undefined && now !== last) focusHeading();
    last = now ?? last;
  });
}
