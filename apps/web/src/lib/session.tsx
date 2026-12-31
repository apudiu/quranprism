/**
 * The session, as Solid sees it. `@qp/api-client` holds the access token and gets a new one
 * with the refresh cookie; this file knows who that is, and what has to happen in the app
 * when it changes.
 *
 * Nothing here waits for it: the page is the same for everybody, and is read and listened to
 * without a session (LSN-1). A session that ends is over where it is, without another page, so
 * that the sound goes on. Only somebody else in the same browser gets a page of their own.
 */
import { ApiError, configure, logIn, logOut, restoreSession, setAccessToken } from "@qp/api-client";
import { isServer, type JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import {
  createContext,
  createEffect,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
} from "solid-js";

import { whenIdle } from "~/lib/idle";
import { inTime } from "~/lib/in-time";
import { hidePage, replacePage } from "~/lib/page";
import { isDisabled, whenDisabled } from "~/lib/query";

/** "unknown" until the cookie was tried; "unreachable" when nobody answered: it may be good. */
export type SessionState = "unknown" | "signed-in" | "signed-out" | "unreachable";

interface SessionContextValue {
  state: Accessor<SessionState>;
  /** Tries again after "unreachable". The page does that by itself as well. */
  restore: () => Promise<void>;
  /**
   * `to` is where it leads. It is loaded from the server when somebody else was signed in on this
   * page before; otherwise the caller goes there. Says which of the two it is.
   */
  signIn: (email: string, password: string, to: string) => Promise<"here" | "leaving">;
  /**
   * Whether the server confirmed it. Without an answer the session is forgotten here all the same,
   * and `isLeftOpen` says so. Throws when the server said no: they are still signed in then.
   */
  signOut: () => Promise<boolean>;
  /** The last sign-out in this browser got no answer: the refresh cookie may still be good. */
  isLeftOpen: Accessor<boolean>;
  /** Whose session it is, as the API says. When it is somebody else by now, the page goes. */
  identify: (user: string) => void;
}

const SessionContext = createContext<SessionContextValue>();

/** Who is signed in in this browser, by id: how one tab tells the others. Nothing secret. */
const KEY = "qp.web.user";
/**
 * A sign-out got no answer. No script can delete the refresh cookie, so until somebody signs in or
 * out again nothing here may use it: it would bring back the person who left.
 */
const LEFT_OPEN = "qp.web.left-open";
const RETRY_MS = 15_000;
/** Longer than a slow phone needs to sign in or out, and shorter than a person waits. */
const LONGEST_MS = 10_000;

function readUser(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    // Blocked: the tabs then do not hear of each other, and each finds out from the API.
    return null;
  }
}

function writeUser(user: string | null): void {
  try {
    if (user === null) localStorage.removeItem(KEY);
    else if (readUser() !== user) localStorage.setItem(KEY, user);
  } catch {
    // As above.
  }
}

function readLeftOpen(): boolean {
  try {
    return localStorage.getItem(LEFT_OPEN) !== null;
  } catch {
    return false;
  }
}

/** Whether it is written down. */
function writeLeftOpen(is: boolean): boolean {
  try {
    if (is) localStorage.setItem(LEFT_OPEN, "1");
    else localStorage.removeItem(LEFT_OPEN);
    return true;
  } catch {
    return false;
  }
}

/** Holds the session. One document serves one person at the most. */
export function SessionProvider(props: { children: JSX.Element }): JSX.Element {
  const [state, setState] = createSignal<SessionState>("unknown");
  const [isLeftOpen, setLeftOpen] = createSignal(false);
  const cache = useQueryClient();
  /** The last account of this document, also after it signed out. */
  let served: string | undefined;
  /** This document had a session, whoever it was. */
  let hasServed = false;
  /** A new page is on its way, and nothing here counts any more. */
  let isLeaving = false;
  /** Counts the ends of sessions: an answer from before one is not the next one's. */
  let round = 0;

  const leaveFor = (address: string): void => {
    isLeaving = true;
    hidePage();
    replacePage(address);
  };
  const again = (): void => leaveFor(location.pathname + location.search);

  const begin = (): void => {
    hasServed = true;
    setState("signed-in");
  };

  const end = (): void => {
    if (isLeaving) return;
    round++;
    setAccessToken(undefined);
    // First this: what is on the page lets go of what it shows, and then it goes.
    setState("signed-out");
    cache.clear();
  };

  /** The account is disabled: its access token lasts some minutes more, and nothing is to use it. */
  const bar = (): void => {
    if (isLeaving) return;
    writeUser(null);
    end();
  };

  const restore = async (): Promise<void> => {
    if (readLeftOpen()) return end();
    const asked = round;
    try {
      const isIn = await restoreSession();
      if (isLeaving || asked !== round) return;
      if (isIn) begin();
      else {
        writeUser(null);
        end();
      }
    } catch (error) {
      if (isLeaving || asked !== round) return;
      if (isDisabled(error)) bar();
      else setState("unreachable");
    }
  };

  // On the server one of these serves everybody, and nobody is signed in there.
  if (!isServer) {
    whenDisabled(bar);
    configure({
      baseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
      onSignedOut: () => {
        writeUser(null);
        end();
        // It ends as well when the cookie is somebody else's by now, who signed in on the admin app.
        whenIdle(() => void restore());
      },
    });
  }

  createEffect(state, (now) => {
    if (now !== "unreachable") return;
    const retry = (): void => void restore();
    const timer = setInterval(retry, RETRY_MS);
    window.addEventListener("online", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
    };
  });

  onSettled(() => {
    /** Another tab signed out, or somebody signed in there. */
    const onStorage = (e: StorageEvent): void => {
      if (isLeaving) return;
      setLeftOpen(readLeftOpen());
      // null: all of the storage was emptied.
      if (e.key !== KEY && e.key !== null) return;
      const user = readUser();
      if (user === null) end();
      else if (served !== undefined && user !== served) again();
      else void restore();
    };
    /**
     * The browser can freeze a page that somebody leaves, and bring it back whole when they
     * press Back. By then somebody else may be signed in, and nobody told this page. So what
     * shows a person goes in hidden, and comes back as a new one.
     */
    let isHidden = false;
    const onFreeze = (e: PageTransitionEvent): void => {
      if (!e.persisted || !hasServed) return;
      isHidden = true;
      hidePage();
    };
    const onReturn = (e: PageTransitionEvent): void => {
      if (!e.persisted) return;
      if (isHidden) again();
      else void restore();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", onFreeze);
    window.addEventListener("pageshow", onReturn);
    setLeftOpen(readLeftOpen());
    // Whoever came to listen does not wait for it.
    const cancel = whenIdle(() => void restore());
    return () => {
      isLeaving = true;
      cancel();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", onFreeze);
      window.removeEventListener("pageshow", onReturn);
    };
  });

  const value: SessionContextValue = {
    state,
    restore,
    isLeftOpen,
    signIn: async (email, password, to) => {
      const { user, access_token } = await inTime(LONGEST_MS, (signal) =>
        logIn({ email, password }, { signal }),
      );
      // Before the other tabs hear of it: they try the cookie, which is a new one now.
      writeLeftOpen(false);
      setLeftOpen(false);
      writeUser(user.id);
      if (hasServed && user.id !== served) {
        leaveFor(to);
        return "leaving";
      }
      round++;
      setAccessToken(access_token);
      served = user.id;
      begin();
      return "here";
    },
    signOut: async () => {
      let isConfirmed = true;
      try {
        await inTime(LONGEST_MS, (signal) => logOut({ signal }));
      } catch (error) {
        // A 401: ended already, which is what they want.
        if (error instanceof ApiError && error.status !== 401) throw error;
        isConfirmed = error instanceof ApiError;
        // Not written down, the next page would sign them in again.
        if (!isConfirmed && !writeLeftOpen(true)) throw error;
      }
      if (isConfirmed) writeLeftOpen(false);
      setLeftOpen(!isConfirmed);
      writeUser(null);
      end();
      return isConfirmed;
    },
    identify: (user) => {
      if (isLeaving) return;
      writeUser(user);
      // The admin app shares the cookie, and signs people in and out without a word to this one.
      if (served !== undefined && served !== user) again();
      else served = user;
    },
  };

  return <SessionContext value={value}>{props.children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside <SessionProvider>");
  return session;
}
