import shared, { apiCallsThroughHooks } from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
  overrides: [
    apiCallsThroughHooks,
    // Signing in and out is neither a read nor a save: it ends everything that is on the page.
    // The language is kept with the account in passing.
    { files: ["src/lib/session.tsx", "src/lib/language.ts"], rules: { "qp/api-calls": "off" } },
    // The dictionaries of the other languages, like those in English.
    { files: ["src/**/messages.*.ts"], rules: { "qp/no-literal-text": "off" } },
    {
      // The other side: the server asks the API for a page, and the service worker for a file.
      files: ["src/server/**", "src/sw.ts"],
      rules: {
        "no-restricted-globals": "off",
        "no-restricted-imports": "off",
        "no-restricted-properties": "off",
      },
    },
  ],
});
