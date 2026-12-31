// What a browser really plays, written down by a sound server of our own that has no loudspeaker.
// It is apart from the one of this machine: nothing is heard, and nobody else's sound is recorded.
import { existsSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { tonesIn, type HeardTone } from "./tones";

const RATE = 16_000;
const SINK = "ears";
const NEEDS = ["pipewire", "pipewire-pulse", "wireplumber", "pw-cli", "pw-record", "ffmpeg"];

/** The programs that are not on this machine. */
export const missingPrograms = (): string[] => NEEDS.filter((name) => Bun.which(name) === null);

/**
 * One pair of ears for one browser. With several on one server, a stream that began while the
 * machine was busy could end up with the neighbour.
 */
export interface Ears {
  /** The surroundings of the browser that is to be heard. */
  env: Record<string, string>;
  /** Everything so far. */
  heard: () => Promise<HeardTone[]>;
  close: () => Promise<void>;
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
  // Longer pieces of sound, or a busy machine leaves holes in them.
  await Bun.write(
    join(folder, "pipewire/pipewire.conf.d/bench.conf"),
    "context.properties = { default.clock.quantum = 2048, default.clock.min-quantum = 2048 }",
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
  start("pipewire");
  const socket = join(folder, "pipewire-0");
  await until(() => existsSync(socket), "pipewire");
  // Only joins what plays to our recorder. The profile leaves the devices of the machine alone.
  start("wireplumber", "--profile=policy");
  start("pipewire-pulse");
  await until(() => existsSync(join(folder, "pulse", "native")), "pipewire-pulse");

  const known = (kind: "Node" | "Link"): Promise<string> =>
    new Response(Bun.spawn(["pw-cli", "ls", kind], { env, stderr: "ignore" }).stdout).text();
  const is = `factory.name=support.null-audio-sink node.name=${SINK} media.class=Audio/Sink`;
  const has = `object.linger=true audio.rate=48000 audio.position=[FL FR]`;
  await start("pw-cli", "create-node", "adapter", `{ ${is} ${has} }`).exited;
  await until(async () => (await known("Node")).includes(`"${SINK}"`), "the sound output");

  const path = join(folder, "heard.raw");
  start(
    ...["pw-record", "--raw", "--target", SINK, "-P", "stream.capture.sink=true"],
    ...["--rate", `${RATE}`, "--channels", "1", "--format", "f32", path],
  );
  await until(async () => (await known("Link")).includes("id "), "the recorder");
  await until(() => Bun.file(path).size > 0, "the recording");

  return {
    env: { ...env, PULSE_SINK: SINK },
    async heard() {
      const bytes = await Bun.file(path).arrayBuffer();
      return tonesIn(new Float32Array(bytes.slice(0, bytes.byteLength & ~3)), RATE);
    },
    async close() {
      process.off("exit", leave).off("SIGINT", breakOff).off("SIGTERM", breakOff);
      const all = [...running];
      for (const one of all) one.kill();
      await Promise.all(all.map((one) => one.exited));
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
