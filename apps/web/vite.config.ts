import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { type Plugin } from "vite";
import { defineConfig } from "vitest/config";

import { inlineScripts, serviceWorker, starter } from "./tools/scripts.ts";

// The shared tsconfig gives app code no globals of a server on purpose. This file needs one.
declare const process: { env: Record<string, string | undefined> };

// localhost on the host, the service "api" inside compose.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:3000";

// Changes cross a bind mount by themselves on Linux. Elsewhere vite has to look for them.
const usePolling = process.env.VITE_USE_POLLING === "true";

/**
 * `--mode asks-the-api`: a build for e2e/failing.test.ts, whose pages ask the API for their Surahs as
 * all will do (C7). Otherwise nobody would see what becomes of a page that got no answer.
 */
const askTheApi: Plugin = {
  name: "qp:ask-the-api",
  enforce: "pre",
  apply: (_, { mode }) => mode === "asks-the-api",
  config: {
    // The plugin below names the folders of an app.
    order: "post",
    handler: () => ({
      build: { outDir: "dist/asks-the-api/client" },
      environments: {
        client: { build: { outDir: "dist/asks-the-api/client" } },
        ssr: { build: { outDir: "dist/asks-the-api/server" } },
      },
    }),
  },
  resolveId: (id) =>
    id === "~/server/stand-in" ? `${import.meta.dirname}/e2e/asks-the-api.ts` : undefined,
};

export default defineConfig(({ command }) => ({
  resolve: { tsconfigPaths: true },
  server: {
    port: Number(process.env.WEB_DEV_PORT ?? 3002),
    strictPort: true,
    // 0.0.0.0, or a published container port does not reach it.
    host: true,
    watch: { usePolling },
    // The browser asks /v1 on this address, and vite hands it on. A build with
    // VITE_API_BASE_URL asks the API itself.
    proxy: { "/v1": apiTarget },
  },
  // The server ships as dist/ alone, so every dependency goes into it.
  ssr: command === "build" ? { noExternal: true } : {},
  build: {
    target: "esnext",
    // A file inside another one is no longer kept by the browser on its own.
    assetsInlineLimit: 0,
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  // What every page needs of the kit: in one file it is smaller than in twenty.
                  name: "kit",
                  test: /\/packages\/ui\/src\/(?:direction|provider|text|verse-font|i18n\/|form\/(?:look|unsaved)|foundation\/(?:Button|Glyph|IconButton|PageHeader|Section|local|digits)|overlay\/(?:Dialog|Toaster|at-risk|on-demand|opener))|\/@lucide\/solid\/dist\/source\/(?:useLucideIcon|iconProps|context)|\/@kobalte\/core\/dist\/i18n-provider\//,
                },
                {
                  // The frame, and who is signed in: the pages of an account use parts of it, which
                  // would otherwise come as a file each.
                  name: "frame",
                  test: /\/apps\/web\/src\/(?:lib\/(?:account|addresses|box|chinese|idle|language|mail-token|navigation|pages|paths|session|tabs|surahs|i18n\/(?:index|languages|t))|components\/(?:Page|shell\/(?:LanguageLinks|Frame|ConfirmNotice|EndedNotice|PageBoundary|SearchBox|TabBar|AccountMenu)))\.tsx?$|\/packages\/app\/src\/(?:session-state|focus|keyboard|menu)\.tsx?$/,
                },
              ],
            },
          },
        },
      },
    },
  },
  plugins: [
    askTheApi,
    solid({
      ssr: true,
      start: {
        entries: { server: "src/entry-server.tsx", client: "src/entry-client.tsx" },
        middleware: "src/server/middleware.ts",
        // Whole pages, not streamed: a stream has sent its status before a page can say that
        // its data did not come.
        renderMode: "async",
        // dist/server/node.js: files first, then pages. src/server/start.ts runs it, with Bun; the
        // name is the plugin's.
        nodeServer: true,
      },
      // Route modules reach the compiler with a query string on their id.
      extensions: [".jsx", ".tsx"],
    }),
    fileRoutes({ types: true }),
    tailwindcss(),
    inlineScripts({ start: "src/start.ts", choose: "src/server/choose.ts" }),
    serviceWorker("src/sw.ts"),
    starter("src/server/start.ts"),
  ],
  test: {
    environment: "jsdom",
    testTimeout: 30_000,
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
    // What uses Solid from node_modules would otherwise run on a second copy of it.
    server: { deps: { inline: [/solid/, /kobalte/] } },
  },
}));
