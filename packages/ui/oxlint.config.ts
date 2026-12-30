import { defineConfig } from "oxlint";

import shared from "./lint/index.js";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  overrides: [
    { files: ["src/**/*.{ts,tsx}"], rules: { "qp/ui-imports": ["error", { kit: true }] } },
    // The look is made here.
    { files: ["src/**/*.{ts,tsx}"], rules: { "qp/own-look": "off" } },
    {
      // The words of the tests.
      files: ["src/testing/**", "src/**/*.test.tsx"],
      rules: { "qp/no-literal-text": "off", "qp/no-bare-form": "off" },
    },
  ],
});
