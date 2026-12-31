// The small script inside the page: it runs before anything is drawn. tools/scripts.ts bundles it.
import { showSavedTheme } from "@qp/ui/theme-store";

import { guardToken } from "~/lib/mail-token";
import { restartWithoutApp } from "~/lib/restart";

showSavedTheme("web");
restartWithoutApp();
guardToken();
