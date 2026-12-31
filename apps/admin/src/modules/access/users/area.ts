import { Users } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "user:view";

/** Accounts, and the groups they are in (ACL-4, ACL-7). */
export const users: Area = {
  navItems: [
    {
      labelKey: "access.users.title",
      hintKey: "access.users.hint",
      href: "/users",
      icon: Users,
      group: "access",
      order: 1,
      phone: 3,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/users", component: lazy(() => import("./UsersPage")), anyOf: [VIEW] },
    { path: "/users/:id", component: lazy(() => import("./UserPage")), anyOf: [VIEW] },
  ],
};
