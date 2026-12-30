import { expect, it, onTestFinished } from "vitest";

import { showPalette } from "./palettes";

it("one attribute on the root changes the palette, and the standard needs none", () => {
  const root = document.documentElement;
  onTestFinished(() => showPalette("green"));
  showPalette("indigo");
  expect(root.getAttribute("data-palette")).toBe("indigo");
  showPalette("green");
  expect(root.hasAttribute("data-palette")).toBe(false);
});
