import { Languages } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "language:view";

/** The languages of the catalog. */
export const languages: Area = {
  navItems: [
    {
      labelKey: "catalog.languages.title",
      hintKey: "catalog.languages.hint",
      href: "/languages",
      icon: Languages,
      group: "catalog",
      order: 4,
      phone: 4,
      anyOf: [VIEW],
    },
  ],
  routes: [{ path: "/languages", component: lazy(() => import("./LanguagesPage")), anyOf: [VIEW] }],
};
