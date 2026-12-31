import { defineModule } from "~/lib/registry";

import { editions } from "./editions/area";
import { languages } from "./languages/area";
import { sources } from "./sources/area";
import { texts } from "./texts/area";
import { translators } from "./translators/area";

export const catalogModule = defineModule("catalog", [
  sources,
  editions,
  texts,
  translators,
  languages,
]);
