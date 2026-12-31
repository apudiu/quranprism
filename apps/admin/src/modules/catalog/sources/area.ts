import { Library } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "source:view";

/** Sources and what they allow (ADM-16, SRC-4). */
export const sources: Area = {
  navItems: [
    {
      labelKey: "catalog.sources.title",
      hintKey: "catalog.sources.hint",
      href: "/sources",
      icon: Library,
      group: "catalog",
      order: 1,
      phone: 9,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/sources", component: lazy(() => import("./SourcesPage")), anyOf: [VIEW] },
    { path: "/sources/:id", component: lazy(() => import("./SourcePage")), anyOf: [VIEW] },
    {
      path: "/sources/:id/delete",
      component: lazy(() => import("./PurgePage")),
      anyOf: ["source:purge"],
    },
    {
      path: "/sources/:id/permissions/new",
      component: lazy(() => import("./NewPermissionPage")),
      anyOf: ["source:update"],
    },
    {
      path: "/sources/:id/permissions/:permissionId",
      component: lazy(() => import("./PermissionPage")),
      anyOf: [VIEW],
    },
  ],
};
