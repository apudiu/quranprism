import { createEffect } from "solid-js";

import css from "~/lib/chinese-font.css?url";
import { locale } from "~/lib/i18n";

let isAsked = false;

/** Somebody asked the browser to load less. Not every browser says so. */
const savesData = (): boolean =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

const SIZE = 24;
/** What the device draws for a letter, in the font that it takes by itself. */
function drawn(letter: string): string | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return undefined;
  pen.font = `${SIZE - 4}px sans-serif`;
  pen.textBaseline = "top";
  pen.fillText(letter, 0, 0);
  return pen.getImageData(0, 0, SIZE, SIZE).data.join();
}

/** Without a font for it, a letter is drawn as every other that is missing. No script is told more. */
export function hasChinese(draw = drawn): boolean {
  const missing = draw("\u{10fffd}");
  return missing === undefined || (draw("国") !== missing && draw("龙") !== missing);
}

/**
 * Chinese stands in the font of the device, which every phone and computer that is used in Chinese
 * has (S56). Only one without gets ours, once the page is there: five slices with the letters that
 * are used most, 281 kB, and the browser loads those that the page needs.
 */
export function useChineseFont(): void {
  createEffect(locale, (language) => {
    if (language !== "zh-Hans" || isAsked || savesData() || hasChinese()) return;
    isAsked = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = css;
    document.head.append(link);
  });
}
