import { NoAccess } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { SendAgain } from "~/components/account/SendAgain";
import { words as w } from "~/components/account/words";
import { useMe } from "~/lib/account";

/** Instead of what waits until the address is confirmed: says so, and sends the email again (ACC-2). */
export function NeedsConfirmed(): JSX.Element {
  const me = useMe();
  return (
    <Show when={me.data}>
      {(person) => (
        <NoAccess
          text={w("unconfirmed.title")}
          detail={w("unconfirmed.text", { email: person().pending_email ?? person().email })}
          action={
            // After a change of the address only the new one gets a link, from where it is changed.
            <Show when={!person().pending_email}>
              <SendAgain mail="verification" email={person().email} />
            </Show>
          }
        />
      )}
    </Show>
  );
}
