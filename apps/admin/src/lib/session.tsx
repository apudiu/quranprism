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
import { hidePage, replacePage } from "~/lib/page";
import { LOGIN, isPublicPath, loginPath } from "~/lib/paths";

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
  /** Throws when the server did not hear of it: they are still signed in then. */
  signOut: () => Promise<void>;
  /** Whose session it is, as the API says. When it is somebody else by now, the page goes. */
  identify: (user: string) => void;
}

const SessionContext = createContext<SessionContextValue>();

/** Who is signed in in this browser, by id: how one tab tells the others. Nothing secret. */
const KEY = "qp.admin.user";
const RETRY_MS = 15_000;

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
  const end = (isWanted: boolean): void => {
    if (isLeaving) return;
    round++;
    mine = undefined;
    setAccessToken(undefined);
    if (!isPublicPath(location.pathname)) {
      if (!isWanted && hasServed) noteEnded({ hadTyped: atRiskIn(document) !== undefined });
      leaveFor(isWanted ? LOGIN : loginPath(location.pathname + location.search));
    }
    // Also where the page goes: until it has, nothing asks the API any more.
    setState("signed-out");
    cache.clear();
  };

  const restore = async (): Promise<void> => {
    const asked = round;
    try {
      const isIn = await restoreSession();
      if (isLeaving || asked !== round) return;
      if (isIn) begin();
      else {
        writeUser(null);
        end(false);
      }
    } catch {
      if (!isLeaving && asked === round) setState("unreachable");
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
      if (isLeaving || (e.key !== KEY && e.key !== null)) return;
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
    signIn: async (email, password, to) => {
      const { user, access_token } = await logIn({ email, password });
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
      try {
        await logOut();
      } catch (error) {
        // Ended already, which is what they want.
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
      writeUser(null);
      end(true);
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
