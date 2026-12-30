import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Button } from "../foundation/Button";
import { useUi } from "../provider";
import { Note } from "./Note";

/**
 * What did not load, in the place where it would be. The rest of the page goes
 * on working.
 */
export function ErrorState(props: {
  error: unknown;
  /** A screen's own words for the API's codes. */
  codes?: Record<string, string>;
  /** Left out where trying again cannot help. */
  onRetry?: () => void;
  busy?: boolean;
  /** What was loaded before is still on the page: only the refresh failed. */
  stale?: boolean;
}): JSX.Element {
  const ui = useUi();
  const canRetry = (): boolean =>
    props.onRetry !== undefined && (ui.canRetry?.(props.error) ?? true);
  return (
    <Note tone="danger" role="alert">
      <p class="font-semibold">{props.stale ? ui.text.refreshFailed : ui.text.loadFailed}</p>
      <p class="text-small text-ink-2">{ui.errorText(props.error, props.codes)}</p>
      <Show when={canRetry()}>
        <Button size="small" class="mt-3" busy={props.busy} onClick={() => props.onRetry?.()}>
          {ui.text.tryAgain}
        </Button>
      </Show>
    </Note>
  );
}
