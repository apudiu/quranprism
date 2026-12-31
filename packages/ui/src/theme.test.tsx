import { flush } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ThemeSwitch } from "./foundation";
import { show } from "./testing/render";
import { nextTheme } from "./theme";
import { saveTheme, savedTheme, showSavedTheme } from "./theme-store";

const root = document.documentElement;
const forget = (): void => {
  localStorage.clear();
  delete root.dataset.theme;
};
beforeEach(() => {
  forget();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
});
afterEach(() => {
  vi.unstubAllGlobals();
  forget();
});

const open = (): void => {
  show(() => <ThemeSwitch />);
  flush();
};
const button = (): HTMLButtonElement => document.querySelector("button")!;
const chosen = (): string | undefined =>
  button().getAttribute("aria-label")?.replace("Theme: ", "").toLowerCase();
const press = (): void => {
  button().click();
  flush();
};
/** What the device is set to. */
const device = (dark: boolean): void => {
  vi.stubGlobal("matchMedia", () => ({ matches: dark }));
};
const scheme = (): string | null => document.querySelector("meta")!.getAttribute("content");

it("follows the device until somebody chooses", () => {
  open();
  expect(chosen()).toBe("system");
  expect(root.dataset.theme).toBeUndefined();
});

it("shows and keeps what is chosen, and lets go of it again", () => {
  open();
  press();
  expect([root.dataset.theme, scheme(), savedTheme("test"), chosen()]).toEqual([
    "dark",
    "dark",
    "dark",
    "dark",
  ]);
  press();
  expect([root.dataset.theme, scheme(), chosen()]).toEqual(["light", "light", "light"]);
  press();
  expect([root.dataset.theme, scheme(), chosen()]).toEqual([undefined, "light dark", "system"]);
  expect(localStorage).toHaveLength(0);
});

it("shows the choice before the app is there, and begins with it", () => {
  saveTheme("test", "light");
  showSavedTheme("test");
  expect([root.dataset.theme, scheme()]).toEqual(["light", "light"]);
  open();
  expect(chosen()).toBe("light");
});

it.each([
  ["another tab", "storage"],
  ["the page after this one, before Back", "pageshow"],
])("takes over what was chosen in %s", (_, event) => {
  open();
  saveTheme("test", "dark");
  expect(root.dataset.theme).toBeUndefined();
  window.dispatchEvent(new Event(event));
  flush();
  expect([root.dataset.theme, chosen()]).toEqual(["dark", "dark"]);
});

it("puts a page right that is older than the choice", () => {
  saveTheme("test", "dark");
  open();
  expect([root.dataset.theme, chosen(), savedTheme("test")]).toEqual(["dark", "dark", "dark"]);
});

it("goes through all three, and the first press can always be seen", () => {
  const round = (dark: boolean): string[] => {
    device(dark);
    const first = nextTheme("system");
    return [first, nextTheme(first), nextTheme(nextTheme(first))];
  };
  expect(round(false)).toEqual(["dark", "light", "system"]);
  expect(round(true)).toEqual(["light", "dark", "system"]);
});

it("holds for the page where storage is blocked", () => {
  const blocked = (): never => {
    throw new DOMException("no", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
  showSavedTheme("test");
  open();
  press();
  window.dispatchEvent(new Event("pageshow"));
  flush();
  expect([root.dataset.theme, chosen()]).toEqual(["dark", "dark"]);
});

it("takes nothing for a theme that is none", () => {
  localStorage.setItem("qp.test.theme", '"><script>');
  expect(savedTheme("test")).toBe("system");
});

it("is chosen for each app apart, also where they share their storage", () => {
  open();
  press();
  expect([savedTheme("test"), savedTheme("other")]).toEqual(["dark", "system"]);
});

it("gives the bar of the browser the color of the theme that was chosen", () => {
  for (const mine of ["light", "dark"]) {
    document.head.insertAdjacentHTML(
      "beforeend",
      `<meta name="theme-color" media="(prefers-color-scheme: ${mine})" data-theme-bar="${mine}">`,
    );
  }
  const media = () =>
    [...document.querySelectorAll<HTMLMetaElement>("[data-theme-bar]")].map((bar) => bar.media);
  saveTheme("test", "dark");
  showSavedTheme("test");
  expect(media()).toEqual(["not all", "all"]);
  saveTheme("test", "light");
  showSavedTheme("test");
  expect(media()).toEqual(["all", "not all"]);
  saveTheme("test", "system");
  showSavedTheme("test");
  expect(media()).toEqual(["(prefers-color-scheme: light)", "(prefers-color-scheme: dark)"]);
});
