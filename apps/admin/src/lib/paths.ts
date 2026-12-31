import { webAddress } from "~/lib/web-address";

export const HOME = "/";
export const LOGIN = "/login";
/** The pages of all shared parts, in development only. */
export const DEMO = "/design";
/** One kind of them, such as the buttons. */
export const demoPart = (kind: string): string => `${DEMO}/${kind}`;

/**
 * Where listeners are. Whoever is no member of staff is sent there (ADM-15). undefined when the
 * address is missing or leads back to this app: going there would load this page again and again.
 */
export function webApp(): string | undefined {
  const address = webAddress(import.meta.env.VITE_WEB_URL);
  return address && new URL(address).origin !== location.origin ? `${address}/` : undefined;
}
/** The email about a new password leads there too. */
export const forgotPassword = (): string | undefined => {
  const web = webApp();
  return web && `${web}forgot-password`;
};

/** Whether an address is a page or inside it: /groups/7 is at /groups, /groups-old is not. */
export const isAt = (pathname: string, href: string): boolean =>
  pathname === href || pathname.startsWith(`${href}/`);

/**
 * Whether a page opens without a session. The router ignores case and a trailing slash, so this
 * does too: "/Login/" is the sign-in page, and asking for a session there would never end.
 */
export function isPublicPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "").toLowerCase();
  return path === LOGIN || (import.meta.env.DEV && isAt(path, DEMO));
}

/** The sign-in page, remembering where the person was going. */
export const loginPath = (from: string): string =>
  from === HOME ? LOGIN : `${LOGIN}?redirect=${encodeURIComponent(from)}`;

/**
 * Where to go after sign-in, from a `redirect` parameter that anyone can write.
 *
 * Checking the text is not enough: a browser reads "/\evil.example" and "/<tab>/evil.example" as
 * another host. So the URL parser decides, against an origin that nothing real can have. Its
 * answer is checked once more, because "/.//evil.example" leaves a path that is itself
 * "//evil.example".
 */
export function safeRedirect(raw: string | null): string {
  if (!raw?.startsWith("/")) return HOME;
  const origin = "http://app.invalid";
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return HOME;
  }
  if (url.origin !== origin || url.pathname.startsWith("//")) return HOME;
  // Back to the sign-in page would only redirect again.
  if (isPublicPath(url.pathname)) return HOME;
  return url.pathname + url.search + url.hash;
}
