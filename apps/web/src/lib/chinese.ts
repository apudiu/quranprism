import css from "@fontsource-variable/noto-sans-sc/wght.css?url";
import { createEffect } from "solid-js";

import { locale } from "~/lib/i18n";

let isAsked = false;

/** Somebody asked the browser to load less. Not every browser says so. */
const savesData = (): boolean =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/**
 * The Chinese font, once a page is in Chinese. It is cut into slices, of which the browser loads
 * those with letters of the page; the list of them alone is 50 kB. So nothing waits for it: until
 * then the font of the device stands there, and every device that is set to Chinese has one. A list
 * of all Surahs takes 1.6 MB of it, so whoever saves data keeps their own.
 */
export function useChineseFont(): void {
  createEffect(locale, (language) => {
    if (language !== "zh-Hans" || isAsked || savesData()) return;
    isAsked = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = css;
    document.head.append(link);
  });
}
