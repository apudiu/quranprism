import type { JSX } from "@solidjs/web";
import { Show, onSettled } from "solid-js";

import { ended, recallEnded } from "~/lib/ended";
import { t } from "~/lib/i18n";

/** Above the sign-in page: why somebody who had a session is here. */
export function EndedNotice(): JSX.Element {
  onSettled(recallEnded);
  return (
    <Show when={ended()}>
      {(why) => (
        <p role="status" class="px-4 pt-5 md:px-7">
          {t(why().hadTyped ? "auth.signInAgainTyped" : "auth.signInAgain")}
        </p>
      )}
    </Show>
  );
}
