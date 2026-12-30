import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/own-look": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "screen.tsx" })).length;
};

it.each([
  ["a size of text", `<p class="text-[13px]" />`],
  ["a colour", `<p class="grid text-[#f00]" />`],
  ["a colour under the mouse", `<p class="hover:bg-[red]/50" />`],
  ["a colour from a variable", `<p class="text-(--mine)" />`],
  ["a line", `<p class="border-s-[3px]" />`],
  ["a corner", `<p class="rounded-t-[9px]" />`],
  ["a shadow", `<p class="shadow-[0_0_4px_black]" />`],
  ["a time", `<p class="transition-colors duration-300" />`],
  ["a motion", `<p class="animate-[spin_3s_linear_infinite]" />`],
  ["a line height", `<p class="leading-7" />`],
  ["space between letters, which tears Persian apart", `<p class="tracking-wide" />`],
  ["one in a constant", "const ROW = `text-[13px] ${more}`;"],
  ["a style", `<p style={{ color: "red" }} />`],
  ["a style as the DOM names it", `<p style={{ "font-size": size() }} />`],
  ["a style in one text", `<p style="width: 3px; box-shadow: none" />`],
])("rejects %s of a screen's own", async (_, code) => {
  expect(await count(code)).toBe(1);
});

it.each([
  [
    "what the design has",
    `<p class="text-small text-ink-2 border-s border-line rounded-control shadow-popup animate-spin transition-colors font-semibold leading-normal" />`,
  ],
  ["how large something is, and where", `<p class="w-[18rem] grid-cols-[1fr_auto] top-[3px]" />`],
  ["how far something is", `<p style={{ "--progress": share(), width: "40%" }} />`],
  ["words", `const text = "from-the-start to-do text-only";`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
