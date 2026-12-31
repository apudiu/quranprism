import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { useChineseFont } from "~/lib/chinese";
import { showLanguage } from "~/lib/i18n";

const fonts = () => document.head.querySelectorAll("link[rel=stylesheet]").length;
let close: () => void;
afterEach(async () => {
  close();
  vi.unstubAllGlobals();
  await showLanguage("en");
});

const open = () =>
  (close = render(() => {
    useChineseFont();
    return undefined;
  }, document.createElement("div")));

it("leaves whoever saves data the font of their device", async () => {
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  await showLanguage("zh-Hans");
  open();
  flush();
  expect(fonts()).toBe(0);
});

it("loads the Chinese font for a Chinese page alone, and once", async () => {
  open();
  flush();
  expect(fonts()).toBe(0);
  for (const language of ["zh-Hans", "fr", "zh-Hans"] as const) {
    await showLanguage(language);
    flush();
  }
  expect(fonts()).toBe(1);
});
