import { getReadingDirection } from "@kobalte/core/i18n";

/** What `<html dir>` has to say for a language: "rtl" for Persian and Arabic. */
export const directionOf = (locale: string): "ltr" | "rtl" => getReadingDirection(locale);

/** Whether lines run from right to left where an element stands. */
export const isMirrored = (el: Element): boolean =>
  // Not dir="auto": that is about one text, and not about the page.
  el.closest('[dir="rtl"], [dir="ltr"]')?.getAttribute("dir") === "rtl";
