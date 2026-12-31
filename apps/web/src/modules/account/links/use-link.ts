import { ApiError } from "@qp/api-client";
import { useApiMutation, type ApiMutation } from "@qp/app/api-mutation";
import { useLocation } from "@solidjs/router";
import { createSignal, onSettled, untrack, type Accessor } from "solid-js";

import { useHeadingAt } from "~/components/account/use-heading";
import { ME, useMe, useReadMeAgain } from "~/lib/account";
import { dropToken, readToken } from "~/lib/mail-token";
import { withoutLanguage } from "~/lib/paths";
import { useSession } from "~/lib/session";

/**
 * wait: the browser has not looked yet. none: no link led here. dead: it was used, is too old, or never
 * was one; the API does not say which.
 */
export type LinkStep = "wait" | "none" | "ask" | "done" | "dead";

/** What the API says of a token that is good for nothing. */
const isDead = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "invalid_token";

export interface Link<V, T> {
  step: Accessor<LinkStep>;
  save: ApiMutation<V>;
  answer: Accessor<T | undefined>;
  /** Whether the link was for another account than the one that is open here. */
  isOther: Accessor<boolean>;
}

/**
 * A page that a link in a mail leads to. Opening it changes nothing, because programs that look at
 * mails open links too. The token goes when it was used, when it is refused, and when the page is left,
 * also by Back and Forward, but not when only the language changes.
 */
export function useLink<V, T>(options: {
  mutationFn: (token: string, value: V) => Promise<T>;
  /** See useApiMutation. */
  isRepeatable?: boolean;
  /** Whether the open account shows that it was meant, by what the API says of it before and after. */
  isMine: (before: Person, after: Person, answer: T) => boolean;
}): Link<V, T> {
  const location = useLocation();
  const { state } = useSession();
  const me = useMe();
  const readAgain = useReadMeAgain();
  const [token, setToken] = createSignal<string | null>();
  const [result, setResult] = createSignal<{ answer: T } | "dead">();
  /** The account was read again after it. */
  const [isRead, setRead] = createSignal(false);
  onSettled(() => {
    const look = (): void =>
      void setToken(readToken(withoutLanguage(untrack(() => location.pathname))) ?? null);
    // The browser can bring back a page as it was left. Its token is gone by then (guardToken).
    const onReturn = (e: PageTransitionEvent): void => void (e.persisted && look());
    look();
    window.addEventListener("pageshow", onReturn);
    return () => {
      window.removeEventListener("pageshow", onReturn);
      dropToken();
    };
  });
  const person = (): Person | undefined => (state() === "signed-in" ? me.data : undefined);
  let before: Person | undefined;
  const save = useApiMutation<V, T>({
    isForGuests: true,
    isRepeatable: options.isRepeatable,
    invalidates: () => [ME],
    mutationFn: async (value) => {
      // As it was: the object itself changes when the account is read again.
      before = untrack(() => person() && { ...person()! });
      try {
        return await options.mutationFn(untrack(token)!, value);
      } catch (error) {
        if (isDead(error)) {
          dropToken();
          // It may be used because they confirmed on another device: then all is well, and is said so.
          if (person()) await readAgain();
          setResult("dead");
        }
        throw error;
      }
    },
    onSuccess: (answer) => {
      dropToken();
      setResult({ answer });
      void save.settled().then(() => setRead(true));
    },
  });
  const step = (): LinkStep => {
    const now = result();
    if (now) return now === "dead" ? "dead" : "done";
    const link = token();
    return link === undefined ? "wait" : link ? "ask" : "none";
  };
  useHeadingAt(() => (step() === "wait" ? undefined : step()));
  const answer = (): T | undefined => {
    const now = result();
    return now === "dead" ? undefined : now?.answer;
  };
  const isOther = (): boolean => {
    const now = result();
    const after = person();
    if (!isRead() || !now || now === "dead" || !before || !after) return false;
    return !options.isMine(before, after, now.answer);
  };
  return { step, save, answer, isOther };
}

type Person = NonNullable<ReturnType<typeof useMe>["data"]>;
