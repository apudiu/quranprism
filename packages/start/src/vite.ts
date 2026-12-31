// For an app that runs in the browser alone. Its page is one file, the same for everybody and for
// every address. This puts a small script into it that runs before anything is drawn, and makes
// the server that hands the files out, with the headers that belong to them.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { build, type Plugin, type Rolldown } from "vite";

const INLINE = /<script>([\s\S]*?)<\/script>/g;

/** What a page may load, from where, and who may show it in a frame. */
export function policy(html: string, elsewhere: readonly (string | undefined)[]): string {
  const hashes = [...html.matchAll(INLINE)].map(
    ([, code]) => `'sha256-${createHash("sha256").update(code!).digest("base64")}'`,
  );
  const hosts = elsewhere.flatMap((url) => (url ? [new URL(url).origin] : []));
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(" "),
    "img-src 'self' data: blob:",
    ["connect-src 'self'", ...hosts].join(" "),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** One file with all that it needs, made small, that works as soon as it is loaded. */
async function bundled(file: string): Promise<Rolldown.OutputChunk> {
  const [{ output }] = (await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    resolve: { tsconfigPaths: true },
    build: {
      write: false,
      minify: true,
      lib: { entry: file, formats: ["iife"], name: "start" },
    },
  })) as [Rolldown.RolldownOutput];
  return output[0];
}

/** `file` is the script; `elsewhere` are the hosts that the browser may talk to besides ours. */
export function staticApp(options: {
  file: string;
  elsewhere: readonly (string | undefined)[];
}): Plugin {
  let root = "";
  return {
    name: "qp:static-app",
    config: () => ({ build: { outDir: "dist/client" } }),
    configResolved: (config) => void (root = config.root),
    transformIndexHtml: {
      // After vite, which would make a file of it.
      order: "post",
      handler: async () => [
        {
          tag: "script",
          children: (await bundled(join(root, options.file))).code.trim(),
          injectTo: "head",
        },
      ],
    },
    // Not closeBundle: that comes after a build that failed too, and its error about the missing
    // page would hide why.
    writeBundle: {
      async handler() {
        if (this.environment.config.command !== "build") return;
        const html = readFileSync(join(root, "dist/client/index.html"), "utf8");
        await build({
          configFile: false,
          logLevel: "warn",
          publicDir: false,
          define: { PAGE_POLICY: JSON.stringify(policy(html, options.elsewhere)) },
          build: {
            ssr: join(import.meta.dirname, "server.ts"),
            outDir: join(root, "dist/server"),
            // The name that the image starts.
            rolldownOptions: { output: { entryFileNames: "start.js" } },
          },
        });
      },
    },
  };
}
