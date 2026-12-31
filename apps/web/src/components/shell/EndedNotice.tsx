import { NoAnswerError } from "@qp/app/query";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { t } from "~/lib/i18n/t";
import { useSession } from "~/lib/session";

/**
 * Above every page, after a sign-out that got no answer: says so, until the server has confirmed it or
 * somebody signs in. On a shared computer the next person could otherwise go on as the last one.
 */
export function EndedNotice(): JSX.Element {
  const { isLeftOpen, signOut } = useSession();
  const [isBusy, setBusy] = createSignal(false);
  const [isConfirmed, setConfirmed] = createSignal(false);
  const [error, setError] = createSignal<unknown>();
  const again = async (): Promise<void> => {
    if (untrack(isBusy)) return;
    setBusy(true);
    setError(undefined);
    try {
      if (await signOut()) setConfirmed(true);
      else setError(new NoAnswerError());
    } catch (why) {
      setError(why);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show when={isLeftOpen() || isConfirmed()}>
      <div class="px-4 pb-6 md:px-7">
        <p role="status">{t(isLeftOpen() ? "session.leftOpen" : "session.signedOut")}</p>
        <Show when={isLeftOpen()}>
          <Show when={error()}>{(why) => <ErrorNotice message="" error={why()} />}</Show>
          <button
            type="button"
            class="touch-target font-semibold underline underline-offset-2 disabled:opacity-50"
            disabled={isBusy()}
            onClick={() => void again()}
          >
            {t("shell.tryAgain")}
          </button>
        </Show>
      </div>
    </Show>
  );
}
