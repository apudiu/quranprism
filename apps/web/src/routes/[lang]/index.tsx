import type { RouteDefinition } from "@solidjs/router";

import { locale } from "~/lib/i18n";
import { surahs } from "~/lib/surahs";
import { HomePage } from "~/modules/listening/home/HomePage";

export const route = { preload: () => void surahs(locale()) } satisfies RouteDefinition;

export default HomePage;
