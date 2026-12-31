// Somebody at a real browser: what they press, what they hear and what they see.
//   bun --bun playwright-core install --with-deps chromium webkit
//   and pipewire, pipewire-pulse, wireplumber and ffmpeg from the machine
import { existsSync } from "node:fs";

import { chromium, webkit, type Browser, type Page } from "playwright-core";

import { missingPrograms, openEars } from "./ears";
import type { PageEvent, View } from "../src/index";
import type { BenchPage } from "./page";
import { openBench, pitchOf, type Bench } from "./server";
import type { HeardTone, Tones } from "./tones";

export type Kind = "Chrome" | "WebKit";

/** The one of Playwright, or the one of this machine. */
export const CHROME = [chromium.executablePath(), "/usr/bin/google-chrome"].find(existsSync) ?? "";
const isThere: Record<Kind, boolean> = {
  Chrome: CHROME !== "",
  WebKit: existsSync(webkit.executablePath()),
};
const missing = [
  ...missingPrograms(),
  ...Object.entries(isThere).flatMap(([name, is]) => (is ? [] : [name])),
];
if (missing.length > 0) {
  const what = `${missing.join(", ")} missing: see bench/listener.ts`;
  if (process.env.CI) throw new Error(what);
  console.warn(`\nNOT TESTED: ${what}\n`);
}
export const KINDS = (missingPrograms().length > 0 ? [] : ["Chrome", "WebKit"]).filter(
  (name) => isThere[name as Kind],
) as Kind[];

const launch = (kind: Kind, env: Record<string, string>): Promise<Browser> =>
  kind === "WebKit"
    ? webkit.launch({ env })
    : chromium.launch({
        env,
        executablePath: CHROME,
        ignoreDefaultArgs: ["--mute-audio", "--disable-back-forward-cache"],
        // As strict as a phone: each element needs a tap of its own.
        args: ["--autoplay-policy=user-gesture-required"],
      });

export interface Listener {
  page: Page;
  bench: Bench;
  /** Presses a button, as a finger does. */
  press: (button: "play" | "pause" | "next" | "previous") => Promise<void>;
  send: (event: PageEvent) => Promise<void>;
  open: (languages: string[], items: Items, pauses: [number, number]) => Promise<void>;
  /** What came out of the browser until now, by the names of the files. */
  heard: () => Promise<HeardFile[]>;
  shown: () => Promise<BenchPage["shown"]>;
  view: () => Promise<View>;
  /** Does something to the page's audio element behind the back of the player. */
  toElement: (what: (audio: HTMLAudioElement) => void) => Promise<void>;
  /** Waits until the page shows this. */
  sees: (status: string, within_ms?: number) => Promise<void>;
  reads: (file: string, within_ms?: number) => Promise<void>;
  complaints: string[];
  /**
   * What the machine did to the test, if anything. WebKit for Linux plays through GStreamer and
   * PulseAudio, which no phone has. Now and then that breaks down after many quick changes
   * ("Assertion 'm' failed at pulse/thread-mainloop.c"), and on a busy machine a few files in a
   * thousand come out silent, with a bare audio element too. A rare silence of our own making
   * would look the same, so each repeat is printed.
   */
  mishap: () => Promise<string | null>;
  close: () => Promise<void>;
}
type Items = [surah_from: number, ayah_from: number, surah_to: number, ayah_to: number];
export type HeardFile = HeardTone & { name: string };

export async function sitDown(
  kind: Kind,
  tones: Tones,
  { file_ms = 700, init }: { file_ms?: number; init?: () => void } = {},
): Promise<Listener> {
  const bench = await openBench({ tones, file_ms });
  const ears = await openEars();
  const browser = await launch(kind, ears.env);
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const complaints: string[] = [];
  let hasCrashed = false;
  page.on("crash", () => (hasCrashed = true));
  page.on("close", () => (hasCrashed = true));
  page.on("pageerror", (error) => complaints.push(String(error)));
  if (init) await page.addInitScript(init);
  await page.goto(`${bench.origin}/?empty`);
  await page.waitForFunction(() => "bench" in window);

  // The names of the files that share a pitch differ only in their Surah.
  const names = new Map<number, string>();
  return {
    page,
    bench,
    complaints,
    async mishap() {
      if (hasCrashed) return "it crashed";
      if (kind !== "WebKit") return null;
      const files = await page.evaluate(
        () => (window as unknown as { bench: BenchPage }).bench.shown,
      );
      const heard = (await ears.heard()).map(({ pitch }) => pitch);
      // Each time that a file was played has to be there, so what was found is used up.
      const silent = files.find(({ status, of, at }, i) => {
        const until = files[i + 1]?.at ?? at;
        if (status !== "playing" || !of || until - at < 400) return false;
        const found = heard.indexOf(pitchOf(of));
        if (found >= 0) heard.splice(found, 1);
        return found < 0;
      });
      return silent ? `${silent.of} was played, and nothing came out` : null;
    },
    press: (button) => page.click(`#${button}`),
    send: (event) =>
      page.evaluate((one) => (window as unknown as { bench: BenchPage }).bench.send(one), event),
    open: (languages, items, pauses) =>
      page.evaluate(
        ([one, two, three]) => {
          const { send, setupOf } = (window as unknown as { bench: BenchPage }).bench;
          send({ type: "open", setup: setupOf(one, two, three) });
        },
        [languages, items, pauses] as const,
      ),
    async heard() {
      for (const asked of bench.asked) names.set(pitchOf(asked), asked);
      return (await ears.heard()).map((tone) => ({
        ...tone,
        name: names.get(tone.pitch) ?? `pitch ${tone.pitch}`,
      }));
    },
    shown: () => page.evaluate(() => (window as unknown as { bench: BenchPage }).bench.shown),
    view: () => page.evaluate(() => (window as unknown as { bench: BenchPage }).bench.view()),
    toElement: (what) => page.locator("audio").evaluate(what),
    async sees(wanted, within_ms = 15_000) {
      await page.waitForFunction(
        (is) => (window as unknown as { bench: BenchPage }).bench.view().status === is,
        wanted,
        { timeout: within_ms, polling: 20 },
      );
    },
    async reads(file, within_ms = 15_000) {
      await page.waitForFunction(
        (is) => {
          const { shown } = (window as unknown as { bench: BenchPage }).bench;
          const last = shown.at(-1);
          return last?.of === is && last.status === "playing";
        },
        file,
        { timeout: within_ms, polling: 20 },
      );
    },
    async close() {
      await browser.close();
      await ears.close();
      await bench.close();
    },
  };
}
