// Runs oxlint itself over pieces of code, for the tests of the rules: what an
// app gets depends on its overrides as much as on the rules.
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const OXLINT = join(
  dirname(createRequire(import.meta.url).resolve("oxlint/package.json")),
  "bin/oxlint",
);
/** As a file writes it, with the shared parts by their address. */
const HERE = JSON.stringify(new URL("./index.js", import.meta.url).href);

let waiting = [];

/**
 * The names of the rules that `code` breaks in `file`, sorted.
 *
 * `config` is the text of an oxlint.config.ts, where `shared` and
 * `apiCallsThroughHooks` are what packages/ui/lint/index.js exports. All that is
 * asked in one moment goes into one run, so the tests ask at the same time.
 */
export function lint(code, { config, file }) {
  return new Promise((resolve, reject) => {
    if (waiting.length === 0) setTimeout(run, 20);
    waiting.push({ code, config, file, resolve, reject });
  });
}

async function run() {
  const cases = waiting;
  waiting = [];
  const dir = await mkdtemp(join(tmpdir(), "qp-lint-"));
  try {
    await Promise.all(
      cases.map(async ({ code, config, file }, i) => {
        const at = join(dir, `${i}`, file);
        await mkdir(dirname(at), { recursive: true });
        await writeFile(at, code);
        await writeFile(
          join(dir, `${i}`, "oxlint.config.ts"),
          `import shared, { apiCallsThroughHooks } from ${HERE};\nvoid [shared, apiCallsThroughHooks];\nexport default ${config};\n`,
        );
      }),
    );
    const { diagnostics, number_of_files } = await answer(dir);
    if (number_of_files !== cases.length) {
      throw new Error(`oxlint looked at ${number_of_files} files of ${cases.length}`);
    }
    const found = cases.map(() => []);
    for (const { code, message, filename } of diagnostics) {
      const which = Number(relative(dir, join(dir, relative(dir, filename))).split(sep)[0]);
      // Code that cannot be read has no rule, and would pass for code without a mistake.
      if (!code) found[which] = new Error(`${message}\n${cases[which].code}`);
      else if (Array.isArray(found[which])) found[which].push(nameOf(code));
    }
    cases.forEach(({ resolve, reject }, i) =>
      Array.isArray(found[i]) ? resolve(found[i].sort()) : reject(found[i]),
    );
  } catch (error) {
    for (const { reject } of cases) reject(error);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** "qp(api-calls)" is qp/api-calls, and "eslint(no-var)" is no-var. */
const nameOf = (code) =>
  code.replace(/^eslint\((.*)\)$/, "$1").replace(/^([^(]+)\((.*)\)$/, "$1/$2");

function answer(dir) {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [OXLINT, "--format", "json", "--ignore-pattern", "**/oxlint.config.ts", dir],
      { cwd: dirname(fileURLToPath(import.meta.url)), maxBuffer: 1e8 },
      (error, stdout, stderr) => {
        try {
          resolve(JSON.parse(stdout));
        } catch {
          // It says why on stdout, when it cannot read a config.
          reject(new Error(`oxlint: ${stdout || stderr || error}`));
        }
      },
    );
  });
}
