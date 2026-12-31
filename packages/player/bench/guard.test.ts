import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { until } from "./ears";

/** A run with two folders and a program in each, which then ends in this way. */
const run = (ending: string): string => `
  import { openFolder } from "${join(import.meta.dir, "guard.ts")}";
  for (const name of ["one", "two"]) {
    const { folder, start } = await openFolder(name);
    console.log(folder, start(["sleep", "300"]).pid);
  }
  ${ending}`;

test.concurrent.each([
  ["is killed", `process.kill(process.pid, "SIGKILL")`],
  ["is broken off", `process.kill(process.pid, "SIGINT")`],
  ["ends without a goodbye", "process.reallyExit(1)"],
  ["ends too early", "process.exit(0)"],
])("nothing stays behind when a run %s", async (_, ending) => {
  const one = Bun.spawn(["bun", "-e", run(ending)], { stdout: "pipe", stderr: "inherit" });
  const started = (await new Response(one.stdout).text()).trim().split("\n");
  expect(started).toHaveLength(2);
  for (const line of started) {
    const [folder = "", pid = ""] = line.split(" ");
    await until(() => !existsSync(folder) && !existsSync(`/proc/${pid}`), "the end of all of it");
  }
});
