import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal, untrack } from "solid-js";

import { useMe } from "~/lib/account";
import { isAccountPage } from "~/lib/account-pages";
import { withoutLanguage } from "~/lib/paths";
import { isFirstTelling } from "~/lib/session";

type Part = typeof import("~/components/account/Unconfirmed");

/**
 * Above one page, once after each sign-in on this device, while the address is not confirmed. The pages
 * of an account say it themselves. Few ever see it, so it is loaded when somebody does.
 */
export function ConfirmNotice(): JSX.Element {
  const me = useMe();
  const location = useLocation();
  const page = (): string => withoutLanguage(location.pathname);
  const isWaiting = (): boolean => me.data !== undefined && !me.data.email_verified_at;
  const [shown, setShown] = createSignal<{ on: string; part: Part }>();
  createEffect(
    () => (isWaiting() && !isAccountPage(page()) ? page() : undefined),
    (on) => {
      if (on === undefined || untrack(shown)) return;
      void import("~/components/account/Unconfirmed").then(
        (part) => {
          // They may have gone on meanwhile: then the next page says it.
          if (untrack(page) === on && isFirstTelling()) setShown({ on, part });
        },
        () => undefined,
      );
    },
  );
  const part = (): Part | undefined =>
    isWaiting() && shown()?.on === page() ? shown()?.part : undefined;
  return (
    <Show when={part()} keyed>
      {({ Unconfirmed }) => <Unconfirmed />}
    </Show>
  );
}
