import shared, { apiCallsThroughHooks } from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  overrides: [
    apiCallsThroughHooks,
    // Signing in and out is neither a read nor a save: it ends everything that is on the page.
    { files: ["src/lib/session.tsx"], rules: { "qp/api-calls": "off" } },
  ],
});
