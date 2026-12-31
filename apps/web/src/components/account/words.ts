import { texts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** The texts that the pages of an account share. */
export const words = texts<typeof en>("components/account");
