import { beforeEach, expect, it, vi } from "vitest";

import { soundIsOn } from "~/lib/playing";
import { partBroke, tryAgain } from "~/lib/release";

const reload = vi.fn();
const again = vi.fn();
const GONE = new TypeError("Failed to fetch dynamically imported module: /assets/page-1.js");

beforeEach(() => {
  vi.useRealTimers();
  reload.mockClear();
  again.mockClear();
  soundIsOn(() => false);
  vi.stubGlobal("location", { pathname: "/en/search", reload });
  vi.stubGlobal("fetch", () => Promise.resolve(new Response()));
});

/** Somebody presses "Try again", and the part breaks once more. */
async function inVain(error: unknown): Promise<void> {
  await partBroke(error);
  tryAgain(error, again);
  await partBroke(error);
}

it.each([
  "Failed to fetch dynamically imported module: /assets/page-1.js",
  "error loading dynamically imported module: /assets/page-1.js",
  "Importing a module script failed.",
  "Unable to preload CSS for /assets/page-1.css",
])("asks for the script alone, and for a new page only when it is gone: %s", async (message) => {
  await partBroke(new TypeError(message));
  expect(reload).not.toHaveBeenCalled();
  tryAgain(new TypeError(message), again);
  expect(again).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
  await partBroke(new TypeError(message));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("never loads the page anew while something plays (LSN-12)", async () => {
  soundIsOn(() => true);
  await inVain(GONE);
  expect(again).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
});

it("does not without a connection, for another fault, on another page or much later", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await inVain(GONE);
  vi.stubGlobal("fetch", () => Promise.resolve(new Response()));
  await inVain(new Error("one of ours"));
  tryAgain(GONE, again);
  vi.stubGlobal("location", { pathname: "/en", reload });
  await partBroke(GONE);
  vi.useFakeTimers();
  tryAgain(GONE, again);
  vi.advanceTimersByTime(31_000);
  await partBroke(GONE);
  expect(reload).not.toHaveBeenCalled();
});
