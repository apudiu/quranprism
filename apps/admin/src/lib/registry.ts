// What an area of a module adds to the app. The frame makes its navigation and its routes
// from this and names no module.
import type { Icon } from "@qp/ui/foundation";
import type { RouteSectionProps } from "@solidjs/router";
import type { Component } from "solid-js";

import type { MessageKey } from "~/lib/i18n";

/** Who may open something. Without it, every member of staff. */
export interface Opens {
  /** Permissions; one is enough. The API checks again on every call. */
  anyOf?: readonly string[];
}

export type NavGroup = "catalog" | "access";

export interface NavItem extends Opens {
  labelKey: MessageKey;
  /** One sentence under it on the start page. */
  hintKey: MessageKey;
  href: string;
  icon: Icon;
  group: NavGroup;
  /** Its place in the group; 0 when left out, and then the order of the registry. */
  order?: number;
  /** Its place in the bar at the bottom of the phone, which holds the highest four. */
  phone?: number;
}

export interface ModuleRoute extends Opens {
  path: string;
  /** From lazy(). */
  component: Component<RouteSectionProps> & { preload?: () => unknown };
}

/** A folder of a module, built by one slice. */
export interface Area {
  navItems?: NavItem[];
  routes?: ModuleRoute[];
}

export interface FrontendModule {
  id: string;
  navItems: NavItem[];
  routes: ModuleRoute[];
}

export const defineModule = (id: string, areas: readonly Area[]): FrontendModule => ({
  id,
  navItems: areas.flatMap((area) => area.navItems ?? []),
  routes: areas.flatMap((area) => area.routes ?? []),
});
