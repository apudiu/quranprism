import { NoAnswerError } from "@qp/app/query";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, onSettled, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { ended, recallEnded } from "~/lib/ended";
import { t } from "~/lib/i18n";
import { useSession } from "~/lib/session";

/** Above the sign-in page: why somebody who had a session is here. */
export function EndedNotice(): JSX.Element {
  onSettled(recallEnded);
  return (
    <>
      <Show when={ended()}>
        {(why) => (
          <p role="status" class="px-4 pt-5 md:px-7">
            {t(why().isDisabled ? "auth.disabled" : "auth.signInAgain")}
            <Show when={why().hadTyped}> {t("auth.typedIsGone")}</Show>
          </p>
        )}
      </Show>
      <LeftOpen />
    </>
  );
}

/** A sign-out got no answer: says so, until the server has confirmed it or somebody signs in. */
function LeftOpen(): JSX.Element {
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
      <div class="px-4 pt-5 md:px-7">
        <p role="status">{t(isLeftOpen() ? "auth.leftOpen" : "auth.signedOut")}</p>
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
