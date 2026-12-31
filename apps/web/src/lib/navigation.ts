import type { Icon } from "@qp/ui/foundation";
import { Bookmark, BookOpen, Clock, ListMusic, Search, Settings } from "@qp/ui/icons";
import { useLocation } from "@solidjs/router";

import type { MessageKey } from "~/lib/i18n/t";
import { isPage } from "~/lib/pages";
import { inLanguage, withoutLanguage } from "~/lib/paths";

export interface Place {
  /** Without the language: "/playlists". */
  path: string;
  name: MessageKey;
  icon?: Icon;
}

/**
 * Where one can go from every page. One whose page is not built yet is left out, and comes by
 * itself with its file in routes/[lang].
 */
const MAIN: readonly Place[] = [
  { path: "/", name: "nav.home", icon: BookOpen },
  { path: "/search", name: "nav.search", icon: Search },
  { path: "/playlists", name: "nav.playlists", icon: ListMusic },
  { path: "/bookmarks", name: "nav.bookmarks", icon: Bookmark },
];
const OWN: readonly Place[] = [
  { path: "/history", name: "nav.history", icon: Clock },
  { path: "/settings", name: "nav.settings", icon: Settings },
];
const GUEST: readonly Place[] = [
  { path: "/sign-in", name: "nav.signIn" },
  { path: "/sign-up", name: "nav.signUp" },
];
const ABOUT: readonly Place[] = [
  { path: "/sources", name: "nav.sources" },
  { path: "/donate", name: "nav.donate" },
  { path: "/sponsors", name: "nav.sponsors" },
  { path: "/privacy", name: "nav.privacy" },
  { path: "/terms", name: "nav.terms" },
];

const built = (places: readonly Place[]) => {
  let there: Place[] | undefined;
  return (): Place[] => (there ??= places.filter((place) => isPage(inLanguage("en", place.path))));
};

/** The bar at the bottom of a phone, and the header of a desktop. Four at the most. */
export const mainPlaces = built(MAIN);
/** What a listener has: at the account. */
export const ownPlaces = built(OWN);
/** For whoever is not signed in. Nothing needs it (LSN-1). */
export const guestPlaces = built(GUEST);
/** The footer. */
export const aboutPlaces = built(ABOUT);

/** "page" for the open page, "true" for one that it is inside of. */
export function useCurrent(): (path: string) => "page" | "true" | undefined {
  const location = useLocation();
  return (path) => {
    const open = withoutLanguage(location.pathname);
    if (open === path) return "page";
    // A Surah belongs to the list that it is opened from.
    if (path === "/") return /^\/(surah|juz)\//.test(open) ? "true" : undefined;
    return open.startsWith(`${path}/`) ? "true" : undefined;
  };
}
