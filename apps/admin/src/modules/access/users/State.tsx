import type { UserView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Badge } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";

import { words } from "./messages.en";

const w = createTranslator(words);

/** Whether somebody can sign in, and may change things (ACC-2, ACC-7). None of it asks for a colour. */
export function State(props: { user: UserView }): JSX.Element {
  return (
    <Badge>
      {props.user.is_disabled
        ? w("disabled")
        : props.user.email_verified
          ? w("active")
          : w("unconfirmed")}
    </Badge>
  );
}
