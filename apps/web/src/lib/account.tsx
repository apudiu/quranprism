import { getMe, type Me } from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { createContext, createEffect, useContext } from "solid-js";

import { useSession } from "~/lib/session";

export const ME = ["me"];

/** What is asked once for the whole app. */
const SharedMe = createContext<ApiQuery<Me>>();

/** Asks once who is signed in. useMe answers from here. */
export function AccountProvider(props: { children: JSX.Element }): JSX.Element {
  const { identify } = useSession();
  const me = useApiQuery<Me>(() => ({
    queryKey: ME,
    queryFn: ({ signal }) => getMe({ signal }),
    // At every return to the tab: the admin app shares the session, and can change whose it is.
    isAlwaysOld: true,
  }));
  createEffect(
    () => me.data?.id,
    (id) => {
      if (id !== undefined) identify(id);
    },
  );
  return <SharedMe value={me}>{props.children}</SharedMe>;
}

/** Who is signed in. `data` is undefined for a guest, for whom everything works as well. */
export function useMe(): ApiQuery<Me> {
  const me = useContext(SharedMe);
  if (!me) throw new Error("useMe must be used inside <AccountProvider>");
  return me;
}

/** Asks who they are once more, and is done when that is known, or could not be had. */
export function useReadMeAgain(): () => Promise<void> {
  const cache = useQueryClient();
  return () => cache.refetchQueries({ queryKey: ME, exact: true });
}
