import shared from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  overrides: [
    {
      // The hooks that all others have to go through, and what they keep in the cache.
      files: ["src/{api-query,api-mutation,running-saves,query}.ts", "src/testing/**"],
      rules: { "no-restricted-imports": "off", "no-restricted-globals": "off" },
    },
  ],
});
