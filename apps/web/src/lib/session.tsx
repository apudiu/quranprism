/**
 * The session, as Solid sees it. `@qp/api-client` holds the access token and gets a new one
 * with the refresh cookie; this file knows who that is, and what has to happen in the app
 * when it changes.
 *
 * Nothing here waits for it: the page is the same for everybody, and is read and listened to
 * without a session (LSN-1). A session that ends is over where it is, without another page, so
 * that the sound goes on. Only somebody else in the same browser gets a page of their own.
 */
import {
  ApiError,
  configure,
  logIn,
  logOut,
  logOutEverywhere,
  restoreSession,
  setAccessToken,
} from "@qp/api-client";
import { inTime } from "@qp/app/in-time";
import { hidePage, replacePage } from "@qp/app/page";
import { isDisabled, whenDisabled } from "@qp/app/query";
import { SessionStateContext, type SessionState } from "@qp/app/session-state";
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
import { dropToken } from "~/lib/mail-token";
import { shareRefresh } from "~/lib/tabs";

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
  /** On every device. Throws when the server did not confirm it: they are still signed in then. */
  signOutEverywhere: () => Promise<void>;
  /** The last sign-out in this browser got no answer: the refresh cookie may still be good. */
  isLeftOpen: Accessor<boolean>;
  /** Whose session it is, as the API says. When it is somebody else by now, the page goes. */
  identify: (user: string) => void;
}

const SessionContext = createContext<SessionContextValue>();

/**
 * Somebody signed in in this browser: only then is the API asked for a session. It holds a new random
 * value for each sign-in, so that the other tabs hear of every one, and says nothing about the person.
 */
const MARK = "qp.web.signed-in";
/**
 * A sign-out got no answer. No script can delete the refresh cookie, so until somebody signs in or
 * out again nothing here may use it: it would bring back the person who left.
 */
const LEFT_OPEN = "qp.web.left-open";
const RETRY_MS = 15_000;
/** Longer than a slow phone needs to sign in or out, and shorter than a person waits. */
const LONGEST_MS = 10_000;

function readMark(): string | null {
  try {
    return localStorage.getItem(MARK);
  } catch {
    // Blocked, and the cookie with it.
    return null;
  }
}

const TOLD = "qp.web.told";
/** True once for each sign-in on this device: for what somebody is told a single time. */
export function isFirstTelling(): boolean {
  const marked = readMark();
  try {
    if (marked === null || localStorage.getItem(TOLD) === marked) return false;
    localStorage.setItem(TOLD, marked);
    return true;
  } catch {
    return false;
  }
}

function mark(isIn: boolean): void {
  try {
    if (isIn) localStorage.setItem(MARK, Math.random().toString(36).slice(2));
    else localStorage.removeItem(MARK);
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
  let asking: { marked: string; answer: Promise<boolean> } | undefined;

  const leaveFor = (address: string): void => {
    isLeaving = true;
    // Whoever is next here has nothing to do with a link that was opened before.
    dropToken();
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

  /**
   * There is no session for this browser any more. Of a disabled account the access token lasts some
   * minutes more, and nothing is to use it.
   */
  const bar = (): void => {
    if (isLeaving) return;
    mark(false);
    end();
  };

  const restore = async (): Promise<void> => {
    const marked = readMark();
    if (readLeftOpen() || marked === null) return end();
    const asked = round;
    // Whoever asks meanwhile gets the same answer, which is about the mark that was there before.
    asking ??= { marked, answer: restoreSession().finally(() => (asking = undefined)) };
    const before = asking.marked;
    try {
      const isIn = await asking.answer;
      if (isLeaving || asked !== round) return;
      if (isIn) begin();
      // Somebody signed in in another tab since it was asked: that refusal is not about them.
      else if (readMark() !== before) void restore();
      else bar();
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
      share: shareRefresh(),
      onSignedOut: () => {
        end();
        // It ends as well when the cookie is somebody else's by now, who signed in in another tab or
        // on the admin app. When it is nobody's, the mark goes and the other tabs hear of it.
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
      if (e.key !== MARK && e.key !== null) return;
      if (readMark() !== null) void restore();
      else end();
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
    // Whoever came to listen does not wait for it, and who never signed in causes no request at all.
    let cancel = (): void => undefined;
    if (readMark() === null) end();
    else cancel = whenIdle(() => void restore());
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
      mark(true);
      dropToken();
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
      mark(false);
      end();
      return isConfirmed;
    },
    signOutEverywhere: async () => {
      await inTime(LONGEST_MS, (signal) => logOutEverywhere({ signal }));
      bar();
    },
    identify: (user) => {
      if (isLeaving) return;
      // The admin app shares the cookie, and signs people in and out without a word to this one.
      if (served !== undefined && served !== user) again();
      else served = user;
    },
  };

  return (
    <SessionContext value={value}>
      <SessionStateContext value={state}>{props.children}</SessionStateContext>
    </SessionContext>
  );
}

export function useSession(): SessionContextValue {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside <SessionProvider>");
  return session;
}
