// Small scripts that are no part of the app: those inside a page, and the service worker.
import { createHash } from "node:crypto";
import { join } from "node:path";

import { build, type Plugin, type Rolldown } from "vite";

/** One file with all that it needs, made small, that works as soon as it is loaded. */
async function bundled(
  root: string,
  file: string,
  define: Record<string, string> = {},
): Promise<Rolldown.OutputChunk> {
  const [{ output }] = (await build({
    root,
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    resolve: { tsconfigPaths: true },
    define,
    build: {
      write: false,
      minify: true,
      lib: { entry: join(root, file), formats: ["iife"], name: "it" },
    },
  })) as [Rolldown.RolldownOutput];
  return output[0];
}

const PREFIX = "virtual:inline/";

/** `import code from "virtual:inline/start"`: the text of a script, to stand in a page. */
export function inlineScripts(files: Record<string, string>): Plugin {
  let root = "";
  return {
    name: "qp:inline-scripts",
    configResolved: (config) => void (root = config.root),
    resolveId: (id) => (id.startsWith(PREFIX) ? `\0${id}` : undefined),
    async load(id) {
      if (!id.startsWith(`\0${PREFIX}`)) return undefined;
      const file = files[id.slice(PREFIX.length + 1)];
      if (!file) return undefined;
      const { code, moduleIds } = await bundled(root, file);
      for (const used of moduleIds) this.addWatchFile(used);
      return `export default ${JSON.stringify(code.trim())}`;
    },
  };
}

/**
 * /sw.js, with a sum of the files of the app in it: with each release that changes one, the
 * browser takes the new worker and the files of the last one go.
 */
export function serviceWorker(file: string): Plugin {
  let root = "";
  return {
    name: "qp:service-worker",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    configResolved: (config) => void (root = config.root),
    async generateBundle(_, bundle) {
      const files = Object.keys(bundle).sort();
      const release = createHash("sha256").update(files.join()).digest("hex");
      const { code } = await bundled(root, file, {
        __RELEASE__: JSON.stringify(release.slice(0, 12)),
        // Not the list of our Chinese font, which hardly any device asks for.
        __FILES__: JSON.stringify(
          files
            .filter((name) => /\.(?:js|css)$/.test(name) && !name.includes("chinese-font"))
            .map((name) => `/${name}`),
        ),
      });
      this.emitFile({ type: "asset", fileName: "sw.js", source: code });
    },
  };
}

/** dist/server/start.js: what runs the built app. */
export function starter(file: string): Plugin {
  let root = "";
  return {
    name: "qp:starter",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "ssr",
    configResolved: (config) => void (root = config.root),
    async generateBundle() {
      const { output } = (await build({
        root,
        configFile: false,
        logLevel: "warn",
        publicDir: false,
        build: {
          write: false,
          ssr: join(root, file),
          rolldownOptions: {
            external: ["virtual:listener"],
            // The build plugin puts it there under this name.
            output: { paths: { "virtual:listener": "./node.js" } },
          },
        },
      })) as Rolldown.RolldownOutput;
      this.emitFile({ type: "asset", fileName: "start.js", source: output[0].code });
    },
  };
}
