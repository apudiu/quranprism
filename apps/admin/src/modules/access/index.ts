import { defineModule } from "~/lib/registry";

import { groups } from "./groups/area";

export const accessModule = defineModule("access", [groups]);
