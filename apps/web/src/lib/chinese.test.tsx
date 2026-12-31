import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { hasChinese, useChineseFont } from "~/lib/chinese";
import { showLanguage } from "~/lib/i18n";

const fonts = () => document.head.querySelectorAll("link[rel=stylesheet]").length;
let close: (() => void) | undefined;
afterEach(async () => {
  close?.();
  close = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await showLanguage("en");
});

const open = () =>
  (close = render(() => {
    useChineseFont();
    return undefined;
  }, document.createElement("div")));

/** A browser whose device has these letters, and draws the same box for all others. */
const device = (letters: string) => (letter: string) => (letters.includes(letter) ? letter : "box");
const draws = (draw: (letter: string) => string) => {
  let last = "";
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillText: (letter: string) => (last = letter),
    getImageData: () => ({ data: [draw(last)] }),
  } as never);
};

it("knows whether the device has a font for Chinese", () => {
  expect(hasChinese(device("国龙"))).toBe(true);
  expect(hasChinese(device("国"))).toBe(false);
  expect(hasChinese(device(""))).toBe(false);
  // A browser that does not tell: the device has one, as nearly every one does.
  expect(hasChinese(() => undefined as never)).toBe(true);
});

it("leaves Chinese to the font of the device (S56)", async () => {
  draws(device("国龙"));
  await showLanguage("zh-Hans");
  open();
  flush();
  expect(fonts()).toBe(0);
});

it("leaves whoever saves data the font of their device", async () => {
  draws(device(""));
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  await showLanguage("zh-Hans");
  open();
  flush();
  expect(fonts()).toBe(0);
});

it("loads ours for a Chinese page alone, and once", async () => {
  draws(device(""));
  open();
  flush();
  expect(fonts()).toBe(0);
  for (const language of ["zh-Hans", "fr", "zh-Hans"] as const) {
    await showLanguage(language);
    flush();
  }
  expect(fonts()).toBe(1);
});

it("has the five common slices as the package has them, and never more than 300 kB", () => {
  const home = dirname(createRequire(import.meta.url).resolve("@fontsource-variable/noto-sans-sc"));
  const facesIn = (css: string) =>
    [
      ...css.matchAll(
        /url\(['"]?(?:\.|@fontsource-variable\/noto-sans-sc)\/(files\/[^'")]+)[^}]*?unicode-range:\s*([^;}]+)/g,
      ),
    ].map(([, file, range]) => ({ file: file!, range: range!.replace(/\s+/g, "") }));
  const theirs = facesIn(readFileSync(join(home, "wght.css"), "utf8"));
  const ours = facesIn(readFileSync("src/lib/chinese-font.css", "utf8"));
  expect(ours).toHaveLength(5);
  for (const face of ours) expect(theirs).toContainEqual(face);
  const size = ours.reduce((sum, { file }) => sum + statSync(join(home, file)).size, 0);
  expect(size).toBeLessThan(300_000);
});
