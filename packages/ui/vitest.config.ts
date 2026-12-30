import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [solid()],
        test: {
          name: "node",
          // tokens.test.ts reads the colours; without this a style sheet is empty.
          css: true,
          include: ["src/**/*.test.ts", "lint/**/*.test.js"],
          // lint/run-oxlint.js takes all cases that ask at once into one run.
          maxConcurrency: 500,
          // Each of those runs starts oxlint, which takes its time on a machine with much to do.
          testTimeout: 30_000,
        },
      },
      {
        plugins: [solid()],
        test: {
          name: "browser",
          // More than what one step may wait (testing/render.tsx).
          testTimeout: 30_000,
          environment: "jsdom",
          include: ["src/**/*.test.tsx"],
          exclude: ["src/**/*.server.test.tsx"],
          setupFiles: ["src/testing/setup.ts"],
        },
      },
      {
        // What the server sends, which the page policy judges.
        plugins: [solid({ ssr: true })],
        test: {
          name: "server",
          // Said aloud: it is what makes the plugin resolve Solid's server build.
          environment: "node",
          server: { deps: { inline: [/solid/, /kobalte/] } },
          include: ["src/**/*.server.test.tsx"],
        },
      },
    ],
  },
});
