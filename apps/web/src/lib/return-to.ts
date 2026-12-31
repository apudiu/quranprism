import { isEntry } from "~/lib/account-pages";
import { locale } from "~/lib/i18n";
import { isPage } from "~/lib/pages";
import { inLanguage, withoutLanguage } from "~/lib/paths";

type Address = { readonly pathname: string; readonly search: string; readonly hash: string };

/**
 * Where to go after signing in: a page of ours in the language of now, or undefined. Anybody can write
 * such a link, and one that led to another site would be a trap with our name on it.
 */
export function returnTo(search: string): string | undefined {
  const asked = new URLSearchParams(search).get("to");
  if (!asked?.startsWith("/")) return undefined;
  const origin = "http://app.invalid";
  if (!URL.canParse(asked, origin)) return undefined;
  const url = new URL(asked, origin);
  // "//evil.example" and "/\evil.example" name another host, and "/x/..//evil.example" would for a browser.
  if (url.origin !== origin || url.pathname.startsWith("//")) return undefined;
  if (!isPage(url.pathname) || isEntry(url.pathname)) return undefined;
  return inLanguage(locale(), withoutLanguage(url.pathname)) + url.search + url.hash;
}

/** The address of a page that signs somebody in and then comes back to `from`. */
export function comesBack(entry: "/sign-in" | "/sign-up", from: Address): string {
  const back = isEntry(from.pathname)
    ? returnTo(from.search)
    : from.pathname + from.search + from.hash;
  const address = inLanguage(locale(), entry);
  // The first page is where one gets to anyway.
  return !back || withoutLanguage(back) === "/"
    ? address
    : `${address}?${new URLSearchParams({ to: back }).toString()}`;
}
