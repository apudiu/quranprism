import { FileText } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "audit_log:view";

/** What was changed, by whom (ADM-12, ADM-13). */
export const audit: Area = {
  navItems: [
    {
      labelKey: "access.audit.title",
      hintKey: "access.audit.hint",
      href: "/audit-log",
      icon: FileText,
      group: "access",
      order: 3,
      phone: 1,
      anyOf: [VIEW],
    },
  ],
  routes: [{ path: "/audit-log", component: lazy(() => import("./AuditPage")), anyOf: [VIEW] }],
};
