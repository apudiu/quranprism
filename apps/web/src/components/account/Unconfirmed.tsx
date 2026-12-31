import { Note } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";

import { words as w } from "~/components/account/words";
import { pathTo } from "~/lib/pages";

/** Says once, and quietly, what waits until the address is confirmed. */
export function Unconfirmed(): JSX.Element {
  return (
    <div class="px-4 pb-6 md:px-7">
      <Note tone="info">
        <p>{w("unconfirmed.told")}</p>
        <p>
          <a href={pathTo("/verify-email")} class="touch-target text-brand underline">
            {w("unconfirmed.confirm")}
          </a>
        </p>
      </Note>
    </div>
  );
}
