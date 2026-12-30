/// <reference types="vite/client" />
// The few rules that a list on paper hangs on. What a browser makes
// of them is looked at in a browser, as a PDF.
import { expect, test } from "vitest";

import css from "./kit.css?raw";

/** What stands between the braces after `start`, without comments. */
function inside(text: string, start: string): string {
  const from = text.indexOf(`${start} {`);
  if (from < 0) return "";
  const open = text.indexOf("{", from + start.length);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return "";
}

const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
/** The rules for paper that are in no other rule. */
const paper = plain
  .split(/^(?=@media print \{)/m)
  .slice(1)
  .map((part) => inside(part, "@media print"))
  .join("\n");

test("a list on paper names its columns on every page, and has no controls", () => {
  expect(inside(paper, "[data-list]")).toContain("display: table;");
  expect(inside(paper, "[data-list] > thead")).toContain("display: table-header-group;");
  // As a footer the total would stand on every page.
  expect(inside(paper, "[data-list] > tfoot")).toContain("display: table-row-group;");
  expect(inside(paper, "[data-list] > * > tr")).toContain("break-inside: avoid;");
  // Stronger than what makes every cell a cell again.
  expect(inside(paper, "[data-list] > * > tr > .print\\:hidden")).toContain("display: none;");
});

test("nothing of a list is cut off on paper", () => {
  expect(inside(paper, ":has(> [data-list])")).toContain("overflow: visible;");
  expect(inside(paper, "[data-list] > tfoot")).toContain("content-visibility: visible;");
});
