import shared from "@qp/ui/lint";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [shared],
  ignorePatterns: shared.ignorePatterns,
});
