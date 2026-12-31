import { useLocation } from "@solidjs/router";
import { createMemo } from "solid-js";

import { mayOpen, useMe, type Me } from "~/lib/account";
import type { MessageKey } from "~/lib/i18n";
import { HOME, isAt } from "~/lib/paths";
import type { NavGroup, NavItem, Opens } from "~/lib/registry";
import { modules } from "~/modules";

/** The groups in their order. */
const GROUPS: NavGroup[] = ["catalog", "access"];

export const GROUP_LABEL: Record<NavGroup, MessageKey> = {
  catalog: "groups.catalog",
  access: "groups.access",
};

/** Beside "More", which is always there. */
const PLACES_ON_PHONE = 4;

export interface Group {
  id: NavGroup;
  items: NavItem[];
}

const entries = modules.flatMap((m) => m.navItems);

/** What somebody can open (ADM-15): by their permissions, never by the name of a group (ACL-5). */
export const itemsFor = (me: Me | undefined, from: readonly NavItem[] = entries): NavItem[] =>
  me ? from.filter((item) => mayOpen(item, me) === true) : [];

export const grouped = (items: readonly NavItem[]): Group[] =>
  GROUPS.map((id) => ({
    id,
    items: items.filter((i) => i.group === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  })).filter((group) => group.items.length > 0);

/** The most important ones for the bar at the bottom of a phone, highest first. */
export const onPhone = (items: readonly NavItem[]): NavItem[] =>
  items
    .filter((i) => i.phone !== undefined)
    .sort((a, b) => (b.phone ?? 0) - (a.phone ?? 0))
    .slice(0, PLACES_ON_PHONE);

export function useNavigation() {
  const me = useMe();
  const items = createMemo(() => itemsFor(me.data));
  const groups = createMemo(() => grouped(items()));
  const phone = createMemo(() => onPhone(items()));
  return {
    /** Whether the answer is on its way. Until then nothing is in it: no entry comes and goes. */
    get isPending() {
      return me.isPending;
    },
    get groups() {
      return groups();
    },
    get phone() {
      return phone();
    },
    /** Certain, unlike an empty list, which may only not be there yet. */
    get isEmpty() {
      return me.data !== undefined && items().length === 0;
    },
  };
}

/**
 * Which entry the open page belongs to: the longest address that leads to it, so that
 * /users/disabled is not also /users. "page" for the page itself, "true" for one inside it.
 */
export function useCurrent(): (href: string) => "page" | "true" | undefined {
  const location = useLocation();
  const page = createMemo(() =>
    entries
      .map((item) => item.href)
      .filter((href) => isAt(location.pathname, href))
      .reduce((longest, href) => (href.length > longest.length ? href : longest), ""),
  );
  return (href) => {
    if (href !== page()) return undefined;
    return location.pathname === href ? "page" : "true";
  };
}

const ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

/**
 * "/groups/:id" as something to compare an address with. An id is one of the API's, so
 * /groups/new is no record.
 */
const pattern = (path: string): RegExp =>
  new RegExp(
    `^${path
      .split("/")
      .map((part) =>
        /^:(id|\w+Id)$/.test(part)
          ? ID
          : part.startsWith(":")
            ? "[^/]+"
            : part.replace(/\W/g, "\\$&"),
      )
      .join("/")}/?$`,
    "i",
  );

const known: { path: RegExp; page: Opens }[] = modules
  .flatMap((m) => m.routes)
  // The plainest first: /groups/new is not a group called new.
  .toSorted((a, b) => a.path.split(":").length - b.path.split(":").length)
  .map((route) => ({ path: pattern(route.path), page: route }));

/** Whether somebody can open an address: false where there is no such page. */
export function useCanOpen(): (href: string) => boolean | undefined {
  const me = useMe();
  return (href) => {
    const path = href.replace(/[?#].*$/, "");
    if (path === HOME) return true;
    const found = known.find((k) => k.path.test(path));
    return found ? mayOpen(found.page, me.data) : false;
  };
}
