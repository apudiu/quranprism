import type { JSX } from "@solidjs/web";

import { SharedMe, createMe } from "~/lib/account";

/** Asks once who is signed in and what they may do. useMe answers from here. */
export function AccountProvider(props: { children: JSX.Element }): JSX.Element {
  const me = createMe();
  return <SharedMe value={me}>{props.children}</SharedMe>;
}
