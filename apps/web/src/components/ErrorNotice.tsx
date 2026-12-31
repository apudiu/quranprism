import { UnclearSaveError } from "@qp/app/save-errors";
import { CircleAlert } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { canRetry, errorText } from "~/lib/errors";
import { t } from "~/lib/i18n/t";

/**
 * Says what failed, why, and offers to try again when that can help. `message`
 * names what the person was doing; `error` supplies the reason, and all of it
 * for a save that may have worked: "could not" would be a guess.
 */
export function ErrorNotice(props: {
  message: string;
  error?: unknown;
  /** Explanations for the API's domain codes; see errorText(). */
  codes?: Record<string, string>;
  onRetry?: () => void;
  busy?: boolean;
}): JSX.Element {
  return (
    <p role="alert" class="text-small break-words text-danger">
      <CircleAlert class="me-1.5 inline size-4 align-text-bottom" />
      <Show when={!(props.error instanceof UnclearSaveError)}>{props.message} </Show>
      <Show when={props.error}>{errorText(props.error, props.codes)} </Show>
      <Show when={props.onRetry && canRetry(props.error)}>
        <button
          type="button"
          class="touch-target font-semibold underline underline-offset-2 disabled:opacity-50"
          disabled={props.busy}
          onClick={() => props.onRetry?.()}
        >
          {t("shell.tryAgain")}
        </button>
      </Show>
    </p>
  );
}
