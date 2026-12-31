import { locale } from "~/lib/i18n";
import { inLanguage } from "~/lib/paths";
import { Router } from "~/router";

/** Whether there is a page at an address, which begins with its language. */
export const isPage = (address: string): boolean =>
  Router.match(address).some((match) => !match.pattern.includes("*"));

/** "/surah/2" in the language of the page: for every link. */
export const pathTo = (path: string): string => inLanguage(locale(), path);

/**
 * "/surah/2" as a link, or undefined while nobody has built that page: the name then stands without
 * one, and becomes a link by itself once the page is there.
 */
export const linkTo = (path: string): string | undefined => {
  const address = pathTo(path);
  return isPage(address) ? address : undefined;
};
