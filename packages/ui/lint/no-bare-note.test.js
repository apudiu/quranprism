import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/no-bare-note": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "screen.tsx" })).length;
};

it.each([
  ["a yellow line", `<p class="mt-4 border-s-2 border-attn ps-3" />`],
  ["one that does not turn", `<div class="border-l-2 border-danger" />`],
  ["a red one", `<div class="border-s-2 border-danger ps-3" />`],
  ["a green one", `<div role="status" class="mt-4 border-s-3 border-brand ps-3" />`],
  ["the edge of a row", `<li class="border-b border-line border-s-2 border-s-attn" />`],
  ["one at times", `<p class={["mt-2", { "border-s-2 border-attn ps-3": on() }]} />`],
])("rejects %s", async (_, code) => {
  expect(await count(code)).toBe(1);
});

it.each([
  [
    "a grey line, which only holds something together",
    `<div class="border-s-2 border-line ps-3" />`,
  ],
  ["a red border around a field", `<input class="border border-danger" />`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
