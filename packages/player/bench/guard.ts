// Whatever ends a run (a failed test with --bail, a crash, Ctrl+C), nothing of it stays behind.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Waits until its input is closed, which happens at the latest when the run is gone, however it
 * went. Then it ends every program that was started in the folder, and only those, and removes it.
 */
const WATCH = `
cat > /dev/null
cd / || exit
ours() { find /proc -maxdepth 2 -name cwd -lname "$1" -printf "%h\\n" 2>/dev/null | cut -d/ -f3; }
kill $(ours "$1") 2>/dev/null
for tries in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  [ -z "$(ours "$1")" ] && break
  sleep 0.1
done
kill -9 $(ours "$1") 2>/dev/null
# A browser that is just ending may still write.
for tries in 1 2 3 4 5; do
  rm -rf -- "$1" && break
  sleep 1
done
`;

/** As it was when the run began. */
const PLACE = tmpdir();

export interface Guarded {
  folder: string;
  /** Starts a program that ends with the folder. */
  start: (command: string[], env?: Record<string, string>) => Bun.Subprocess;
  /** Ends the programs and removes the folder. */
  close: () => Promise<void>;
}

/** The name is short, because the path of a socket may only have some hundred letters. */
export async function openFolder(name: string): Promise<Guarded> {
  const folder = await mkdtemp(join(PLACE, `qp-${name}-`));
  const quiet = { stdout: "ignore", stderr: "ignore" } as const;
  // In a group of its own, or Ctrl+C would end it before it has cleaned up.
  const watch = Bun.spawn(["sh", "-c", WATCH, "watch", folder], {
    ...{ ...quiet, stdin: "pipe", detached: true, cwd: "/" },
  });
  watch.unref();
  return {
    folder,
    start: (command, env) =>
      Bun.spawn(command, { ...quiet, stdin: "ignore", cwd: folder, ...(env && { env }) }),
    async close() {
      await watch.stdin.end();
      await watch.exited;
    },
  };
}
