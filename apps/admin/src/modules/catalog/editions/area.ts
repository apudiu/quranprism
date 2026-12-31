import { BookOpen } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "translator:view";

/** Editions of the translations (TRA). The API has no rights of their own for them: those of Translators count. */
export const editions: Area = {
  navItems: [
    {
      labelKey: "catalog.editions.title",
      hintKey: "catalog.editions.hint",
      href: "/editions",
      icon: BookOpen,
      group: "catalog",
      order: 2,
      phone: 8,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/editions", component: lazy(() => import("./EditionsPage")), anyOf: [VIEW] },
    {
      path: "/editions/new",
      component: lazy(() => import("./NewEditionPage")),
      anyOf: ["translator:create"],
    },
    { path: "/editions/:id", component: lazy(() => import("./EditionPage")), anyOf: [VIEW] },
  ],
};
