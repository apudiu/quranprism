import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid()],
  test: {
    environment: "jsdom",
    testTimeout: 30_000,
    include: ["src/**/*.test.{ts,tsx}"],
    // What uses Solid from node_modules would otherwise run on a second copy of it.
    server: { deps: { inline: [/solid/, /kobalte/] } },
  },
});
