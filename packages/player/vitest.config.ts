import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["src/**/*.test.{js,ts}"], testTimeout: 60_000, provide: { times: 1 } },
});
