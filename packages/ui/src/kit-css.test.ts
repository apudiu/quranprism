/// <reference types="vite/client" />
import { expect, test } from "vitest";

import css from "./kit.css?raw";

test("only a checkbox looks half chosen: a group of radio buttons without an answer is indeterminate too", () => {
  const rules = css.match(/^.*:indeterminate.*\{$/gm) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((rule) => !rule.includes('[type="checkbox"]:indeterminate'))).toEqual([]);
});
