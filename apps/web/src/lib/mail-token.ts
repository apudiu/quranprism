/**
 * The token of a link in a mail opens an account. It leaves the address before anything else happens:
 * out of an address it gets into the history, into what somebody copies, and into logs. From there on
 * it is in this tab alone, until it was used or its page is left.
 */
const KEY = "qp.web.link";

interface Kept {
  /** The page it is for, without the language. */
  path: string;
  token: string;
}

/** What a link carries: after the "?", or after the "#", which no server ever sees. */
export function tokenIn(search: string, hash: string): string | undefined {
  const find = (part: string) => new URLSearchParams(part.slice(1)).get("token");
  return find(hash) || find(search) || undefined;
}

/** For the script that leads on: the page of the app reads it. */
export function keepToken(path: string, token: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path, token } satisfies Kept));
  } catch {
    // Blocked: the page says that the link has to be opened again.
  }
}

/** The token that a link brought to this page. It stays, so that the page can be loaded again. */
export function readToken(path: string): string | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Kept> | null;
    return kept?.path === path && typeof kept.token === "string" ? kept.token : undefined;
  } catch {
    return undefined;
  }
}

/** It was used, it is worth nothing, or its page is left. */
export function dropToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // It was never there.
  }
}
