import type { RouteDefinition } from "@solidjs/router";

import { locale } from "~/lib/i18n";
import { surahs } from "~/lib/surahs";
import { SearchPage } from "~/modules/listening/search/SearchPage";

export const route = { preload: () => void surahs(locale()) } satisfies RouteDefinition;

export default SearchPage;
