import { createRouter, intentPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { lazy } from "solid-js";
import { pageRoutes } from "virtual:file-routes";

import { gate } from "~/components/Gate";
import { DEMO } from "~/lib/paths";
import { modules } from "~/modules";

/** The pages of the app itself are files in routes/; those of a module come from its areas. */
export const Router = createRouter({
  // The script of a page when a link to it is touched, pointed at or has the focus.
  preloadLinks: intentPreload({ data: false }),
  routes: [
    ...fileRoutes(pageRoutes),
    // Never in a build: vite.config.ts makes sure of that.
    ...(import.meta.env.DEV
      ? [{ path: `${DEMO}/:kind?`, component: lazy(() => import("~/modules/design/DesignPage")) }]
      : []),
    ...modules.flatMap((m) => m.routes.map((r) => ({ path: r.path, component: gate(r) }))),
  ],
});
