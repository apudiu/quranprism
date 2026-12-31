import { texts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

export const t = texts<typeof en>("modules/account/settings");
