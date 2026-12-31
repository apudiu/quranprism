import { CircleAlert } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { t } from "~/lib/i18n";
import { useSession } from "~/lib/session";

/**
 * The line under the top bar, for what concerns more than the page. Empty, it is the space above
 * the title, so the page does not move when it says something.
 */
export function ShellNotice(): JSX.Element {
  const { state, restore } = useSession();
  const [isBusy, setBusy] = createSignal(false);
  const again = async (): Promise<void> => {
    setBusy(true);
    await restore();
    setBusy(false);
  };
  return (
    <div class="flex min-h-6 items-center px-4 md:min-h-8 md:px-7">
      <Show when={state() === "unreachable"}>
        <p role="alert" class="py-1.5 text-small text-danger">
          <CircleAlert class="me-1.5 inline size-4 align-text-bottom" />
          {t("shell.unreachable")}{" "}
          <button
            type="button"
            class="touch-target font-semibold underline underline-offset-2 disabled:opacity-50"
            disabled={isBusy()}
            onClick={() => void again()}
          >
            {t("shell.tryAgain")}
          </button>
        </p>
      </Show>
    </div>
  );
}
