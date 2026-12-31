import { texts, type TextKey } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

export type MessageKey = TextKey<typeof en>;

/** The texts of the frame, the shared parts and the errors: t("shell.menu"). */
export const t = texts<typeof en>("lib/i18n");
