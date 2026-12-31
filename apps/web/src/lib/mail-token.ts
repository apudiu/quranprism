/**
 * The token of a link in a mail opens an account. It leaves the address before anything else happens:
 * out of an address it gets into the history, into what somebody copies, and into logs. From there on
 * it is in this tab alone, and belongs to this one opening of the link: `guardToken` says how long.
 */
import { addressOf, readable } from "~/lib/addresses";
import { inLanguage } from "~/lib/paths";

const KEY = "qp.web.link";

interface Kept {
  /** The page it is for, without the language. */
  path: string;
  token: string;
  /** The app has not had it yet: the page may still have to be asked for more than once. */
  isNew: boolean;
}

type Parts = { readonly pathname: string; readonly search: string; readonly hash: string };

/**
 * What a link carries, wherever a mail program left it: after the "?", after the "#", which no server
 * ever sees, as "&amp;token=", or hanging on the name of the page. Blanks around it are none of it.
 */
export function tokenIn({ pathname, search, hash }: Parts): string | undefined {
  const all = readable(pathname + search + hash).matchAll(/[/?#&;\s]token\s*=[\s+"'<]*([\w-]+)/gi);
  // The last one: what comes after the "#" counts first.
  return [...all].at(-1)?.[1];
}
function write(kept: Kept): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Blocked: the page says that the link has to be opened again.
  }
}

function read(): Partial<Kept> | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Kept> | null;
  } catch {
    return null;
  }
}

/** For the scripts inside a page, which lead on to the page of the app. */
export const keepToken = (path: string, token: string): void => write({ path, token, isNew: true });

/** The token that a link brought to this page. It stays, so that the page can be loaded again. */
export function readToken(path: string): string | undefined {
  const kept = read();
  if (kept?.path !== path || typeof kept.token !== "string") return undefined;
  write({ path, token: kept.token, isNew: false });
  return kept.token;
}

/** It was used, it is worth nothing, or its page is left. */
export function dropToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // It was never there.
  }
}

/** The same page once more: somebody loads it again, or the phone had put it away meanwhile. */
function isReload(): boolean {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return entry?.type === "reload" || (document as { wasDiscarded?: boolean }).wasDiscarded === true;
}

/**
 * Before anything is drawn, on every page: a token stays for the page that its link was opened for, and
 * when that is loaded again. Back, another address or the same one typed anew find none. So nobody who
 * uses the tab next is asked about the link of the one before.
 */
export function guardToken(leadTo = (address: string) => location.replace(address)): void {
  const { language, path, kind, isMangled } = addressOf(location.pathname);
  const kept = read();
  if (kept && (kept.path !== path || !(kept.isNew || isReload()))) dropToken();
  window.addEventListener("pageshow", (e) => {
    // Brought back as it was left, without a new start.
    if (e.persisted) dropToken();
  });
  // What stands behind "#" only the browser knows, so an address with a language comes here at once.
  // With more in it the small page before the app has it (server/choose.ts).
  if (!language || kind !== "link" || isMangled || location.search) return;
  const token = tokenIn({ pathname: "", search: "", hash: location.hash });
  if (!token) return;
  keepToken(path, token);
  leadTo(inLanguage(language, path));
}
