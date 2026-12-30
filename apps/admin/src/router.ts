import { createRouter, intentPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";

/**
 * One router for the server and the browser; it holds routes, not requests.
 * A page is loaded when the pointer rests on its link, or a finger touches it.
 */
export const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  preloadLinks: intentPreload(),
});

export const { paths } = Router;
