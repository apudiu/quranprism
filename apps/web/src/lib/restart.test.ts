import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { restartWithoutApp } from "~/lib/restart";

const reload = vi.fn();
const fail = (tag: string) => {
  const part = document.head.appendChild(document.createElement(tag));
  part.dispatchEvent(new Event("error"));
  part.remove();
  vi.advanceTimersByTime(2_000);
};
restartWithoutApp(reload);

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("loads the page once more when the script of the app does not come, and not for ever", () => {
  fail("script");
  fail("script");
  expect(reload).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  fail("script");
  expect(reload).toHaveBeenCalledTimes(2);
});

it("does not for a picture, a font or an error in the app", () => {
  fail("img");
  fail("link");
  window.dispatchEvent(new ErrorEvent("error", { message: "of the app" }));
  vi.advanceTimersByTime(2_000);
  expect(reload).not.toHaveBeenCalled();
});

it("waits for the connection", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fail("script");
  expect(reload).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("online"));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("does nothing where it cannot count", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  fail("script");
  expect(reload).not.toHaveBeenCalled();
});
