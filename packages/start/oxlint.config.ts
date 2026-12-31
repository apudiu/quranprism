import shared from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  // The one place that asks the API.
  overrides: [{ files: ["src/request.ts"], rules: { "no-restricted-globals": "off" } }],
});
