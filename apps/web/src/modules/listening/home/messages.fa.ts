import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "قرآن را به زبان خود بشنوید",
  description:
    "قرآن را آیه به آیه، رایگان و بدون تبلیغات بشنوید: نخست عربی و سپس ترجمه‌هایی که برمی‌گزینید، همه با صدای انسان.",
  about:
    "هر آیه را نخست به عربی و سپس به زبان‌هایی که برمی‌گزینید می‌شنوید، همیشه با صدای انسان. رایگان است، تبلیغات ندارد و به حساب کاربری نیاز ندارد.",
  surahs: "سوره‌ها",
};
