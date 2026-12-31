import { getMe, type Me as MeAnswer } from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { createContext, createEffect, useContext } from "solid-js";

import type { Opens } from "~/lib/registry";
import { useSession } from "~/lib/session";

export const ME = ["me"];

/** Who is signed in, and what they may do: "group:update" (ACL-4). */
export type Me = MeAnswer;

/**
 * Before the address is confirmed the API refuses all of /v1/admin (ACC-2), whatever the groups
 * say. So nothing is offered, and the page that is left says why.
 */
const toMe = (me: MeAnswer): Me => (me.email_verified_at ? me : { ...me, permissions: [] });

/** What is asked once for the whole app: a read in every link that asks would be many. */
export const SharedMe = createContext<ApiQuery<Me> | null>(null);

export function useMe(): ApiQuery<Me> {
  const me = useContext(SharedMe);
  if (!me) throw new Error("useMe must be used inside <AccountProvider>");
  return me;
}

/** For AccountProvider, and a test of a part alone. */
export function createMe(): ApiQuery<Me> {
  const { identify } = useSession();
  const me = useApiQuery<Me>(() => ({
    queryKey: ME,
    queryFn: async ({ signal }) => toMe(await getMe({ signal })),
    // At every return to the tab: permissions change without a word (ACL, acceptance), and
    // so can the person, since the web app shares the session.
    isAlwaysOld: true,
  }));
  createEffect(
    () => me.data?.id,
    (id) => {
      if (id !== undefined) identify(id);
    },
  );
  return me;
}

export const mayDo = (me: Me, permission: string | undefined): boolean =>
  !permission || me.permissions.includes(permission);

/** Whether they may open a page (ADM-15). undefined while that is not known. */
export function mayOpen(page: Opens, me: Me | undefined): boolean | undefined {
  if (!page.anyOf) return true;
  if (!me) return undefined;
  return page.anyOf.some((permission) => mayDo(me, permission));
}

/**
 * Whether a button that needs a permission is there. False until it is certain. A button that
 * has its own save asks `isForbidden` of that instead.
 */
export function useMay(): (permission: string) => boolean {
  const me = useMe();
  return (permission) => me.data !== undefined && mayDo(me.data, permission);
}
