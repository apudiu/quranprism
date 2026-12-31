import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["src/**/*.test.{js,ts}"], testTimeout: 30_000 },
});
