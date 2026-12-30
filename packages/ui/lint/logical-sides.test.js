import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/logical-sides": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "screen.tsx" })).length;
};

it.each([
  ["a margin", `<p class="ml-4" />`],
  ["a margin that takes back padding", `<p class="md:-mr-2" />`],
  ["padding", `<p class="grid pl-[18px]" />`],
  ["a place", `<p class="absolute right-0" />`],
  ["a place without a value", `<p class="md:left-auto" />`],
  ["text", `<p class="text-left" />`],
  ["a line", `<p class="border-l" />`],
  ["a line with a colour", `<p class="border-r-brand" />`],
  ["a corner", `<p class="rounded-tl-control" />`],
  ["a way", `<p class="translate-x-4" />`],
  ["a way back", `<p class="md:-translate-x-[3px]" />`],
  ["a way over the whole width", `<p class="translate-x-full" />`],
  ["a turning point", `<p class="origin-left" />`],
  ["a turning point in a corner", `<p class="origin-top-right" />`],
  ["a style", `<p style={{ left: "3px" }} />`],
  ["a margin in a style", `<p style={{ "margin-right": gap() }} />`],
  ["a margin as React names it", `<p style={{ marginLeft: "3px" }} />`],
  ["text in a style", `<p style="color: red; text-align: right" />`],
  ["one in a constant", "const ROW = `text-right ${more}`;"],
])("rejects %s that stays at its side", async (_, code) => {
  expect(await count(code)).toBe(1);
});

it.each([
  [
    "sides that turn",
    `<p class="ms-4 pe-2 -me-2 start-0 end-auto text-start border-s rounded-e" />`,
  ],
  ["both sides", `<p class="mx-4 px-2 inset-x-0 border-line border-b" />`],
  ["the middle", `<p class="md:left-1/2 -translate-x-1/2 -translate-1/2" />`],
  ["the middle in a style", `<p style={{ left: "50%", transform: "none" }} />`],
  ["a way that turns", `<p class="translate-x-[calc(1rem*var(--forward))]" />`],
  [
    "up and down, and not at all",
    `<p class="translate-y-4 -translate-y-1/2 translate-x-0 origin-top" />`,
  ],
  [
    "a style that turns",
    `<p style={{ "inset-inline-start": "3px", "text-align": "start", width: "3px" }} />`,
  ],
  ["words", `const text = "left right-hand border-line translate-verse origin-of";`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
