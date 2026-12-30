/// <reference types="vite/client" />
import { expect, test } from "vitest";

import css from "./kit.css?raw";

test("only a checkbox looks half chosen: a group of radio buttons without an answer is indeterminate too", () => {
  const rules = css.match(/^.*:indeterminate.*\{$/gm) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((rule) => !rule.includes('[type="checkbox"]:indeterminate'))).toEqual([]);
});

test("what points along the line turns, and play does not", () => {
  const rule = /\[dir="rtl"\]\s+:is\(([^)]*)\) \{\s*scale: -1 1;/.exec(css)?.[1] ?? "";
  expect(rule.split(/,\s*/)).toEqual([
    ".lucide-arrow-left",
    ".lucide-arrow-right",
    ".lucide-chevron-left",
    ".lucide-chevron-right",
  ]);
  // Sides that stay, but for the marks that are drawn with two of them.
  expect(css).not.toMatch(/^\s*(?:margin|padding|border)?-?(?:left|right):/m);
});
