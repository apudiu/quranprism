import { createRouter, intentPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";

import { gate } from "~/components/Gate";
import { modules } from "~/modules";

/** The pages of the app itself are files in routes/; those of a module come from its areas. */
export const Router = createRouter({
  // The script of a page when a link to it is touched, pointed at or has the focus.
  preloadLinks: intentPreload({ data: false }),
  routes: [
    ...fileRoutes(pageRoutes),
    ...modules.flatMap((m) => m.routes.map((r) => ({ path: r.path, component: gate(r) }))),
  ],
});
