import { staticApp } from "@qp/start/vite";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// The shared tsconfig gives app code no globals of a server on purpose. This file needs one.
declare const process: { env: Record<string, string | undefined> };

// localhost on the host, the service "api" inside compose.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:3000";

// Changes cross a bind mount by themselves on Linux. Elsewhere vite has to look for them.
const usePolling = process.env.VITE_USE_POLLING === "true";

export default defineConfig(({ mode }) => ({
  resolve: { tsconfigPaths: true },
  server: {
    port: Number(process.env.ADMIN_DEV_PORT ?? 3001),
    strictPort: true,
    // 0.0.0.0, or a published container port does not reach it.
    host: true,
    watch: { usePolling },
    // The browser asks /v1 on this address, and vite hands it on. A build with
    // VITE_API_BASE_URL asks the API itself.
    proxy: { "/v1": apiTarget },
  },
  build: { target: "esnext" },
  plugins: [
    // Route modules reach the compiler with a query string on their id.
    solid({ extensions: [".jsx", ".tsx"] }),
    staticApp({ file: "src/start.ts", elsewhere: [loadEnv(mode, ".").VITE_API_BASE_URL] }),
    fileRoutes({ types: true }),
    tailwindcss(),
  ],
  test: {
    environment: "jsdom",
    // More than what one step may wait (lib/testing.tsx).
    testTimeout: 30_000,
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
    // What uses Solid from node_modules would otherwise run on a second copy of it.
    server: { deps: { inline: [/solid/, /kobalte/] } },
  },
}));
