import { defineConfig } from "vitest/config";

/** Many more random cases, for a change of the rules: some minutes. */
export default defineConfig({
  test: { include: ["src/properties.test.ts"], testTimeout: 3_600_000, provide: { times: 25 } },
});
