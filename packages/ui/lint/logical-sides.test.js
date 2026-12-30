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
  ["the middle", `<p class="md:left-1/2 -translate-x-1/2" />`],
  ["words", `const text = "left right-hand border-line";`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
