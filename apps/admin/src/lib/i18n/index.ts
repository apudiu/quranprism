import { createFormatters, createTranslator, type MessageKey as KeyOf } from "@qp/ui";

import { en } from "./messages.en";

export type MessageKey = KeyOf<typeof en>;

/** t("shell.signOut"): the text for a key. */
export const t = createTranslator(en);

/** Day-first dates. */
export const LOCALE = "en-GB";

export const format = createFormatters(LOCALE);
