import shared from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  overrides: [
    {
      // Sound files, not the API. An audio element cannot fetch the next one without being taken.
      files: ["src/browser/ahead.ts"],
      rules: { "no-restricted-globals": "off" },
    },
    {
      // The time comes in with each event, or the same events would not give the same state.
      files: ["src/**/*.ts"],
      excludeFiles: ["src/**/*.test.ts", "src/browser/tabs.ts"],
      rules: {
        "no-restricted-properties": [
          "error",
          { object: "Date", property: "now", message: "The core has no clock: take `now`." },
          { object: "Math", property: "random", message: "The core leaves nothing to chance." },
        ],
      },
    },
  ],
});
