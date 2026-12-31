import { ApiError, forgotPassword, resendVerification } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, onSettled } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { useCountdown } from "~/components/account/countdown";
import { words as w } from "~/components/account/words";

/** An email takes a moment. Whoever presses sooner gets two, and only the last link works. */
const PAUSE = 60;

/** When the last email was asked for in this document. Only the browser writes it. */
let last = 0;
/** Call when the API has sent one: the button to send it again then waits. */
export const mailWasSent = (): void => void (last = Date.now());

/** Sends an email once more, and says from when on it can be asked for again. */
export function SendAgain(props: {
  mail: "verification" | "password";
  email: string;
}): JSX.Element {
  const [left, wait] = useCountdown();
  const [isSent, setSent] = createSignal(false);
  const save = useApiMutation<{ mail: "verification" | "password"; email: string }, void>({
    isForGuests: true,
    isRepeatable: true,
    mutationFn: async ({ mail, email }) => {
      try {
        // Either answers alike whether there is such an account or not.
        await (mail === "password" ? forgotPassword({ email }) : resendVerification({ email }));
      } catch (error) {
        if (error instanceof ApiError && error.status === 429) wait(error.retryAfter ?? PAUSE);
        throw error;
      }
    },
    onSuccess: () => {
      mailWasSent();
      wait(PAUSE);
      setSent(true);
    },
  });
  onSettled(() => wait(PAUSE - Math.floor((Date.now() - last) / 1_000)));
  const press = (): void => {
    setSent(false);
    void save.mutate({ mail: props.mail, email: props.email });
  };
  return (
    <div>
      <Button
        variant="secondary"
        disabled={left() > 0 || save.isBlocked}
        busy={save.isPending}
        onClick={press}
      >
        {w("again.send")}
      </Button>
      {/* Not read out each second: it is found under the button. */}
      <Show when={left() > 0}>
        <p class="figures mt-2 text-small text-ink-2">
          {left() < 90
            ? w.plural("again.inSeconds", left())
            : w.plural("again.inMinutes", Math.ceil(left() / 60))}
        </p>
      </Show>
      <div role="status" class="mt-2 empty:hidden">
        <Show when={isSent()}>
          <p>{w("again.sent")}</p>
        </Show>
      </div>
      <Show when={save.error}>
        {(error) => <ErrorNotice message={w("again.failed")} error={error()} />}
      </Show>
    </div>
  );
}
