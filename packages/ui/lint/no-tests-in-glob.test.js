import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/no-tests-in-glob": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "texts.ts" })).length;
};

it.each([
  ["one name with a star", `import.meta.glob("/src/**/messages.*.ts")`],
  ["with its type and options", `import.meta.glob<object>("./*.tsx", { eager: true })`],
  ["several", `import.meta.glob(["./en.ts", "../**/*.ts"])`],
  ["one that leaves something else out", `import.meta.glob(["./*.ts", "!./index.ts"])`],
])("rejects %s", async (_, code) => {
  expect(await count(`export const files = ${code};`)).toBe(1);
});

it.each([
  ["one that leaves tests out", `import.meta.glob(["/src/**/*.ts", "!/src/**/*.test.*"])`],
  ["by the ends of their names", `import.meta.glob(["./*.tsx", "!./*.test.{ts,tsx}"])`],
  ["files with one name", `import.meta.glob("/src/**/messages.en.ts")`],
  ["pictures", `import.meta.glob("./pictures/*.svg")`],
])("allows %s", async (_, code) => {
  expect(await count(`export const files = ${code};`)).toBe(0);
});
