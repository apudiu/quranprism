import { defineModule } from "~/lib/registry";

import { audit } from "./audit/area";
import { groups } from "./groups/area";
import { users } from "./users/area";

export const accessModule = defineModule("access", [users, groups, audit]);
