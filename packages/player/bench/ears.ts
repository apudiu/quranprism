// What a browser really plays, written down by a sound server of our own that has no loudspeaker.
// It is apart from the one of this machine: nothing is heard, and nobody else's sound is recorded.
import { rmSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { tonesIn, type HeardTone } from "./tones";

const RATE = 16_000;
const NEEDS = ["pipewire", "pipewire-pulse", "wireplumber", "pw-cli", "pw-record", "ffmpeg"];

/** The programs that are not on this machine. */
export const missingPrograms = (): string[] => NEEDS.filter((name) => Bun.which(name) === null);

export interface Ears {
  /** The surroundings of a browser that is to be heard here. */
  env: (name: string) => Promise<Record<string, string>>;
  record: (name: string) => Promise<Recording>;
  close: () => Promise<void>;
}

export interface Recording {
  /** Everything so far. */
  heard: () => Promise<HeardTone[]>;
  stop: () => Promise<void>;
}

export async function openEars(): Promise<Ears> {
  // Short, because the path of a socket may only have some hundred letters.
  const folder = await mkdtemp(join(tmpdir(), "qp-ears-"));
  await mkdir(join(folder, "pulse"));
  // Or a new browser would begin as loud as the one before it had been set to.
  await Bun.write(
    join(folder, "wireplumber/wireplumber.conf.d/bench.conf"),
    "wireplumber.settings = { node.stream.restore-props = false }",
  );
  const env = {
    ...(process.env as Record<string, string>),
    XDG_RUNTIME_DIR: folder,
    PIPEWIRE_RUNTIME_DIR: folder,
    PULSE_RUNTIME_PATH: join(folder, "pulse"),
    PULSE_SERVER: `unix:${join(folder, "pulse", "native")}`,
    XDG_CONFIG_HOME: folder,
    XDG_STATE_HOME: folder,
    DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent",
    DBUS_SYSTEM_BUS_ADDRESS: "unix:path=/nonexistent",
  };
  const running = new Set<Bun.Subprocess>();
  function start(...command: string[]): Bun.Subprocess {
    const one = Bun.spawn(command, { env, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    running.add(one);
    void one.exited.then(() => running.delete(one));
    return one;
  }
  // Nothing stays behind when a run is broken off.
  const leave = (): void => {
    running.forEach((one) => one.kill());
    rmSync(folder, { recursive: true, force: true });
  };
  process.once("exit", leave);
  const breakOff = (): never => process.exit(1);
  process.once("SIGINT", breakOff).once("SIGTERM", breakOff);
  const servers = [start("pipewire")];
  const socket = join(folder, "pipewire-0");
  await until(() => Bun.spawnSync(["test", "-S", socket]).success, "pipewire");
  // Only joins what plays to our recorder. The profile leaves the devices of the machine alone.
  servers.push(start("wireplumber", "--profile=policy"), start("pipewire-pulse"));
  await until(
    () => Bun.spawnSync(["test", "-S", join(folder, "pulse", "native")]).success,
    "pipewire-pulse",
  );

  const nodes = (): string =>
    Bun.spawnSync(["pw-cli", "ls", "Node"], { env, timeout: 5_000 }).stdout.toString();
  const made = new Set<string>();
  async function sink(name: string): Promise<void> {
    if (made.has(name)) return;
    made.add(name);
    const is = `factory.name=support.null-audio-sink node.name=${name} media.class=Audio/Sink`;
    const has = `object.linger=true audio.rate=48000 audio.position=[FL FR]`;
    await start("pw-cli", "create-node", "adapter", `{ ${is} ${has} }`).exited;
    await until(() => nodes().includes(`"${name}"`), name);
  }

  return {
    async env(name) {
      await sink(name);
      return { ...env, PULSE_SINK: name };
    },
    async record(name) {
      await sink(name);
      const path = join(folder, `${name}-${Date.now()}.raw`);
      const recorder = start(
        ...["pw-record", "--raw", "--target", name, "-P", "stream.capture.sink=true"],
        ...["--rate", `${RATE}`, "--channels", "1", "--format", "f32", path],
      );
      await until(() => Bun.file(path).size > 0, "the recorder");
      return {
        async heard() {
          const bytes = await Bun.file(path).arrayBuffer();
          return tonesIn(new Float32Array(bytes.slice(0, bytes.byteLength & ~3)), RATE);
        },
        async stop() {
          recorder.kill();
          await recorder.exited;
          await rm(path, { force: true });
        },
      };
    },
    async close() {
      process.off("exit", leave).off("SIGINT", breakOff).off("SIGTERM", breakOff);
      for (const server of servers.toReversed()) {
        server.kill();
        await server.exited;
      }
      await rm(folder, { recursive: true, force: true });
    },
  };
}

export async function until(is: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let tries = 0; !(await is()); tries++) {
    if (tries > 200) throw new Error(`${what} did not come`);
    await Bun.sleep(50);
  }
}
