/// <reference types="vite/client" />
import { expect, test } from "vitest";

import css from "./kit.css?raw";
import tokens from "./tokens.css?raw";

/** What stands between the braces behind that text. */
function block(of: string, from = css): string {
  const at = from.indexOf(of);
  if (at < 0) throw new Error(`no ${of}`);
  let depth = 0;
  for (let i = from.indexOf("{", at); i < from.length; i++) {
    if (from[i] === "{") depth++;
    else if (from[i] === "}" && --depth === 0) return from.slice(from.indexOf("{", at), i);
  }
  throw new Error(`no end of ${of}`);
}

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

test("what slides goes the other way in Persian (LOC-3)", () => {
  expect(block('\n[dir="rtl"] {', tokens)).toContain("--forward: -1;");
  expect(block('\n[dir="ltr"] {', tokens)).toContain("--forward: 1;");
  // A sheet comes from the end of the line, and the knob of a switch goes there.
  for (const name of ["side-in", "side-out"])
    expect(block(`@keyframes ${name} `, tokens)).toContain(
      "translateX(calc(100% * var(--forward)))",
    );
  expect(block("@utility switch")).toContain("translateX(calc(1.25rem * var(--forward)))");
  // The rest of what moves along the line is the middle of something.
  const others = [...(css + tokens).matchAll(/translate(?:X|3d)?\(([^;]*)\);/g)]
    .map(([, to]) => to!)
    .filter((to) => !to.includes("var(--forward)"));
  expect(others).toEqual([]);
});

test("the arrow of what opens points along the line when it is shut, and down when it is open", () => {
  const summary = block("\n  summary {");
  expect(block("&::before", summary)).toContain("rotate(45deg)");
  expect(block('[dir="rtl"] &::before', summary)).toContain("rotate(-135deg)");
  // Both in one rule, or the shut one of Persian counts more.
  expect(css).toMatch(
    /details\[open\] > summary::before,\s+\[dir="rtl"\] details\[open\] > summary::before \{\s+transform: translateY\(-0\.125rem\) rotate\(135deg\);/,
  );
});

test("a verse runs from right to left on every page, in its own font and no other (CMP-6)", () => {
  const verse = block("@utility verse ");
  expect(verse).toMatch(/^\s+direction: rtl;/m);
  expect(verse).toMatch(/^\s+font-family: var\(--font-verse\);/m);
  expect(tokens).toContain('--font-verse: "Amiri Quran";');
  // Until the font is there it keeps its place and is not seen.
  expect(block(":root:not([data-verse-font]) &", verse)).toContain(
    "animation: verse-late 1ms 30s both",
  );
  expect(block("@keyframes verse-late", tokens)).toMatch(/from \{\s+opacity: 0;/);
});

test("what is typed in its own direction stands at the edge of the page (LOC-3)", () => {
  // Chrome knows it by the first name alone.
  expect(block("@utility from-page-edge ")).toMatch(
    /text-align: -webkit-match-parent;\s+text-align: match-parent;/,
  );
});
