import { CircleUser } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "translator:view";

/** Translators, each of one language. */
export const translators: Area = {
  navItems: [
    {
      labelKey: "catalog.translators.title",
      hintKey: "catalog.translators.hint",
      href: "/translators",
      icon: CircleUser,
      group: "catalog",
      order: 3,
      phone: 5,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/translators", component: lazy(() => import("./TranslatorsPage")), anyOf: [VIEW] },
    { path: "/translators/:id", component: lazy(() => import("./TranslatorPage")), anyOf: [VIEW] },
  ],
};
