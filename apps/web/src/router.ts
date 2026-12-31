import { createRouter, intentPreload, type RouteDefinition } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";

import { loadEveryText, loadTexts } from "~/lib/i18n";
import { LANGUAGES } from "~/lib/i18n/languages";

type Entry = (typeof pageRoutes)[number];

/** The code of a page counts as there once its words are: on the server, which loads it once, all. */
const withTexts = (entries: readonly Entry[]): Entry[] =>
  entries.map((entry) => {
    const { $component: component } = entry;
    if (!component || !("import" in component)) return entry;
    const load = component.import;
    const both = async () => {
      const page = await load();
      await (import.meta.env.SSR ? loadEveryText() : loadTexts());
      return page;
    };
    return { ...entry, $component: { ...component, import: both } };
  });

/** "/de/search" is no page: the first part is one of our languages. */
const inOurLanguages = (route: RouteDefinition): RouteDefinition =>
  String(route.path).startsWith("/:lang")
    ? { ...route, matchFilters: { ...route.matchFilters, lang: LANGUAGES } }
    : route;

/**
 * One router for the server and the browser; it holds routes, not requests. A page is loaded when
 * the pointer rests on its link, or a finger touches it.
 */
export const Router = createRouter({
  routes: fileRoutes(withTexts(pageRoutes)).map(inOurLanguages),
  preloadLinks: intentPreload(),
});
