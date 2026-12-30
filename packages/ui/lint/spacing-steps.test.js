import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/spacing-steps": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "screen.tsx" })).length;
};

it.each([
  ["a margin", `<p class="mt-5" />`],
  ["a gap", `<p class="grid gap-x-10" />`],
  ["a step behind variants", `<p class="md:[&>header+*]:mt-5" />`],
  ["a size of its own", `<p class="mb-[18px]" />`],
  ["one in a list", `<p class={["flex", { "gap-7": on() }]} />`],
  ["one in a constant", `const ROW = "flex gap-2.5";`],
  ["one in a template", "const row = `mt-9 ${more}`;"],
])("rejects %s", async (_, code) => {
  expect(await count(code)).toBe(1);
});

it.each([
  ["the steps", `<p class="mt-0 mb-1 gap-2 gap-x-3 mt-4 md:mt-6 my-8 space-y-12 mx-auto" />`],
  ["the small ones", `<p class="mt-0.5 gap-1.5 gap-px" />`],
  ["padding", `<p class="px-5 py-2.5 pt-7" />`],
  ["a margin that takes back padding", `<p class="-my-2.5 md:-mx-7" />`],
  ["text", `const text = "gap-year";`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
