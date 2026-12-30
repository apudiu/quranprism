import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const problems = (code) =>
  lint(code, {
    config: `{ ...shared, rules: { "qp/ui-imports": ["error", { kit: true }] }, overrides: [] }`,
    file: "part.ts",
  });

it("takes one icon at a time, in the kit too", async () => {
  expect(await problems(`export { default as X } from "@lucide/solid/icons/x";`)).toEqual([]);
  expect(await problems(`import * as Dialog from "@kobalte/core/dialog"; Dialog;`)).toEqual([]);
  expect(await problems(`import * as icons from "@lucide/solid"; icons;`)).toEqual([
    "qp/ui-imports",
  ]);
  expect(await problems(`export { X } from "@lucide/solid/icons";`)).toEqual(["qp/ui-imports"]);
});
