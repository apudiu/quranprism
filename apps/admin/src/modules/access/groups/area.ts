import { Shield } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "group:view";

/** Groups, and what they allow (ACL-3, ACL-7). */
export const groups: Area = {
  navItems: [
    {
      labelKey: "access.groups.title",
      hintKey: "access.groups.hint",
      href: "/groups",
      icon: Shield,
      group: "access",
      order: 2,
      phone: 2,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/groups", component: lazy(() => import("./GroupsPage")), anyOf: [VIEW] },
    { path: "/groups/:id", component: lazy(() => import("./GroupPage")), anyOf: [VIEW] },
  ],
};
