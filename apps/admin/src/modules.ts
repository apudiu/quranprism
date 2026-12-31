// Every module of the app. The order is that of the navigation inside a group.
import type { FrontendModule } from "~/lib/registry";
import { accessModule } from "~/modules/access";
import { catalogModule } from "~/modules/catalog";

export const modules: FrontendModule[] = [catalogModule, accessModule];
