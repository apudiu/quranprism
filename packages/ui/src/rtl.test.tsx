// Persian runs from right to left (LOC-3). The style sheet is checked in kit-css.test.ts and by the
// lint rule qp/logical-sides; this is what the parts do themselves.
import { useLocale } from "@kobalte/core/i18n";
import { createSignal, flush } from "solid-js";
import { beforeEach, expect, it, onTestFinished } from "vitest";

import { dayForKey } from "./calendar/keys";
import { directionOf } from "./direction";
import { PageHeader, TabLinks } from "./foundation";
import { show, until } from "./testing/render";

beforeEach(() => {
  document.documentElement.dir = "rtl";
  onTestFinished(() => document.documentElement.removeAttribute("dir"));
});

it.each([
  ["fa", "rtl"],
  ["ar", "rtl"],
  ["ur-PK", "rtl"],
  ["en", "ltr"],
  ["bn", "ltr"],
  ["zh-Hans", "ltr"],
])("%s runs %s", (locale, direction) => {
  expect(directionOf(locale)).toBe(direction);
});

it("popups and keys follow the language of the page, not that of the browser", () => {
  const [locale, setLocale] = createSignal("fa");
  const Direction = () => <p>{useLocale().direction()}</p>;
  const { root } = show(() => <Direction />, {
    get locale() {
      return locale();
    },
  });
  expect(navigator.language).toBe("en-US");
  expect(root.textContent).toBe("rtl");
  setLocale("fr");
  flush();
  expect(root.textContent).toBe("ltr");
});

it("the arrow keys go through the days as they are seen", () => {
  const { root } = show(() => <button>5</button>);
  const goes = (key: string): string | undefined => {
    let to: string | undefined;
    const button = root.querySelector("button")!;
    button.addEventListener("keydown", (e) => (to = dayForKey(e, "2026-12-05")), { once: true });
    button.dispatchEvent(new KeyboardEvent("keydown", { key }));
    return to;
  };
  expect(["ArrowLeft", "ArrowRight", "ArrowDown"].map(goes)).toEqual([
    "2026-12-06",
    "2026-12-04",
    "2026-12-12",
  ]);
  document.documentElement.dir = "ltr";
  expect(["ArrowLeft", "ArrowRight"].map(goes)).toEqual(["2026-12-04", "2026-12-06"]);
});

it("a row of tabs fades where it goes on, which is at the left", async () => {
  const size = (name: "scrollWidth" | "clientWidth", value: number): void => {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, name));
  };
  size("scrollWidth", 500);
  size("clientWidth", 300);
  const items = [{ label: "سوره‌ها", href: "/surahs" }];
  const { $ } = show(() => <TabLinks label="بخش‌ها" items={items} current="/" />);
  const nav = $("nav");
  await until(() => expect(nav.hasAttribute("data-more-left")).toBe(true));
  expect(nav.hasAttribute("data-more-right")).toBe(false);
  // To the end of the row.
  Object.defineProperty(nav, "scrollLeft", { value: -200 });
  nav.dispatchEvent(new Event("scroll"));
  expect(nav.hasAttribute("data-more-left")).toBe(false);
  expect(nav.hasAttribute("data-more-right")).toBe(true);
});

it("a Latin heading stands at the edge of the page, in its own direction", () => {
  const { $ } = show(() => <PageHeader heading="Al-Fatihah (1)" />);
  expect($("h1").hasAttribute("dir")).toBe(false);
  expect($("h1 > bdi").textContent).toBe("Al-Fatihah (1)");
});
