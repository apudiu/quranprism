/**
 * The session, as Solid sees it. `@qp/api-client` holds the access token and gets a new one
 * with the refresh cookie; this file knows who that is, and what has to happen in the app
 * when it changes.
 */
import { ApiError, configure, logIn, logOut, restoreSession, setAccessToken } from "@qp/api-client";
import { atRiskIn } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import {
  createContext,
  createEffect,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
} from "solid-js";

import { forgetEnded, noteEnded } from "~/lib/ended";
import { inTime } from "~/lib/in-time";
import { hidePage, replacePage } from "~/lib/page";
import { LOGIN, isPublicPath, loginPath } from "~/lib/paths";
import { isDisabled, whenDisabled } from "~/lib/query";

/** "unknown" until the cookie was tried; "unreachable" when nobody answered: it may be good. */
export type SessionState = "unknown" | "signed-in" | "signed-out" | "unreachable";

interface SessionContextValue {
  state: Accessor<SessionState>;
  /** Tries again after "unreachable". The page does that by itself as well. */
  restore: () => Promise<void>;
  /**
   * `to` is where it leads. It is loaded from the server when somebody was signed in on
   * this page before; otherwise the caller goes there.
   */
  signIn: (email: string, password: string, to: string) => Promise<void>;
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
const KEY = "qp.admin.user";
/**
 * A sign-out got no answer. No script can delete the refresh cookie, so until somebody signs in or
 * out again nothing here may use it: it would bring back the person who left.
 */
const LEFT_OPEN = "qp.admin.left-open";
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

/**
 * Holds the session, and moves a person without one to the sign-in page.
 *
 * One document, one session: every way out (the button, a session that was ended, another tab)
 * is a full page load and no navigation. The next person at this computer must not find
 * anything of the last one, and a new document is the one place where that is certain. It also
 * does not wait for Solid, which holds changes back while a page is still loading.
 */
export function SessionProvider(props: { children: JSX.Element }): JSX.Element {
  const [state, setState] = createSignal<SessionState>("unknown");
  const [isLeftOpen, setLeftOpen] = createSignal(readLeftOpen());
  const cache = useQueryClient();
  /** The account of this document; undefined until the API has said it. */
  let mine: string | undefined;
  /** This document had a session. Another one needs another document. */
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

  const begin = (): void => {
    hasServed = true;
    forgetEnded();
    setState("signed-in");
  };

  /** `isWanted`: they signed out, here or in another tab, and are not to come back here. */
  const end = (isWanted: boolean, isBarred = false): void => {
    if (isLeaving) return;
    round++;
    mine = undefined;
    setAccessToken(undefined);
    if (!isPublicPath(location.pathname)) {
      if (!isWanted && hasServed) {
        noteEnded({ hadTyped: atRiskIn(document) !== undefined, isDisabled: isBarred });
      }
      leaveFor(isWanted ? LOGIN : loginPath(location.pathname + location.search));
    }
    // Also where the page goes: until it has, nothing asks the API any more.
    setState("signed-out");
    cache.clear();
  };

  /** The account is disabled: its access token lasts some minutes more, and nothing is to use it. */
  const bar = (): void => {
    if (isLeaving) return;
    writeUser(null);
    end(false, true);
  };
  whenDisabled(bar);

  const restore = async (): Promise<void> => {
    if (readLeftOpen()) return end(false);
    const asked = round;
    try {
      const isIn = await restoreSession();
      if (isLeaving || asked !== round) return;
      if (isIn) begin();
      else {
        writeUser(null);
        end(false);
      }
    } catch (error) {
      if (isLeaving || asked !== round) return;
      if (isDisabled(error)) bar();
      else setState("unreachable");
    }
  };

  configure({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
    onSignedOut: () => {
      writeUser(null);
      end(false);
    },
  });

  createEffect(state, (now) => {
    if (now !== "unreachable") return;
    const again = (): void => void restore();
    const timer = setInterval(again, RETRY_MS);
    window.addEventListener("online", again);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", again);
    };
  });

  onSettled(() => {
    /** Another tab signed out, or somebody signed in there. */
    const onStorage = (e: StorageEvent): void => {
      // null: all of the storage was emptied.
      if (isLeaving) return;
      setLeftOpen(readLeftOpen());
      if (e.key !== KEY && e.key !== null) return;
      const user = readUser();
      if (user === null) {
        if (hasServed) end(true);
      } else if (!hasServed) void restore();
      else if (user !== mine) leaveFor("/");
    };
    /**
     * The browser can freeze a page that somebody leaves, and bring it back whole when they
     * press Back. By then somebody else may be signed in, and nobody told this page. So it
     * goes in hidden, and comes back as a new one.
     */
    const onFreeze = (e: PageTransitionEvent): void => {
      if (e.persisted) hidePage();
    };
    const onReturn = (e: PageTransitionEvent): void => {
      if (e.persisted) leaveFor(location.pathname + location.search);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", onFreeze);
    window.addEventListener("pageshow", onReturn);
    void restore();
    return () => {
      isLeaving = true;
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
      if (hasServed) {
        writeUser(user.id);
        leaveFor(to);
        return;
      }
      round++;
      setAccessToken(access_token);
      mine = user.id;
      writeUser(user.id);
      begin();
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
      end(true);
      return isConfirmed;
    },
    identify: (user) => {
      if (isLeaving) return;
      // The web app shares the cookie, and signs people in and out without a word to this one.
      if (mine !== undefined && mine !== user) {
        writeUser(user);
        leaveFor("/");
        return;
      }
      mine = user;
      writeUser(user);
    },
  };

  return <SessionContext value={value}>{props.children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside <SessionProvider>");
  return session;
}
