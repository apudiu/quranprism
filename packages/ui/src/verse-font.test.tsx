import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { show } from "./testing/render";

const state = () => document.documentElement.dataset.verseFont;

/** Stands in for the fonts of the browser, which jsdom does not have. */
function fonts(family = '"Amiri Quran"') {
  const face = {
    family,
    status: "unloaded",
    come: () => {},
    fail: () => {},
    loaded: Promise.resolve(),
  };
  face.loaded = new Promise((resolve, reject) => {
    face.come = () => resolve();
    face.fail = () => reject(new Error("network"));
  });
  const set = Object.assign(new EventTarget(), {
    *[Symbol.iterator]() {
      yield face;
    },
  });
  Object.defineProperty(document, "fonts", { configurable: true, value: set });
  return {
    ...face,
    start() {
      face.status = "loading";
      set.dispatchEvent(new Event("loading"));
    },
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "fonts");
    delete document.documentElement.dataset.verseFont;
  });
});
const watch = async () => (await import("./verse-font")).watchVerseFont();

it("a verse waits for its font, and shows with it", async () => {
  const font = fonts();
  await watch();
  // Nothing asks for the font before there is a verse, and nothing is wrong with that.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state()).toBeUndefined();
  font.start();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(state()).toBeUndefined();
  font.come();
  await vi.advanceTimersByTimeAsync(0);
  expect(state()).toBe("ready");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state()).toBe("ready");
});

it("a verse shows all the same when its font fails, or takes too long", async () => {
  const font = fonts("Amiri Quran");
  await watch();
  font.start();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state()).toBe("failed");
  // It may still come.
  font.come();
  await vi.advanceTimersByTimeAsync(0);
  expect(state()).toBe("ready");
});

it("a font that is refused is not waited for", async () => {
  const font = fonts();
  await watch();
  font.fail();
  await vi.advanceTimersByTimeAsync(0);
  expect(state()).toBe("failed");
});

it("nothing waits where the font is not known", async () => {
  fonts("Anek");
  await watch();
  expect(state()).toBe("failed");
});

it("every app looks after it, through the provider", async () => {
  vi.useRealTimers();
  const { show: showAnew } = await import("./testing/render");
  expect(showAnew).not.toBe(show);
  showAnew(() => <p />);
  await vi.waitFor(() => expect(state()).toBe("failed"));
});
