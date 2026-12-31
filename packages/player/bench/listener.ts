// Somebody at a real browser: what they press, what they hear and what they see.
//   bun --bun playwright-core install --with-deps chromium webkit
//   and pipewire, pipewire-pulse, wireplumber and ffmpeg from the machine
import { existsSync } from "node:fs";

import { chromium, webkit, type Browser, type Page } from "playwright-core";

import { missingPrograms, openEars } from "./ears";
import type { PageEvent, View } from "../src/index";
import type { BenchPage } from "./page";
import { openBench, pitchOf, type Bench } from "./server";
import type { HeardTone, Sound, Tones } from "./tones";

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
  /** The same site in one more tab, heard with the same ears. */
  another: () => Promise<Page>;
  /** Waits until the page shows this. */
  sees: (status: string, within_ms?: number) => Promise<void>;
  reads: (file: string, within_ms?: number) => Promise<void>;
  complaints: string[];
  /**
   * The browser is gone. WebKit for Linux plays through GStreamer and PulseAudio, which no phone
   * has, and after many quick changes that breaks down now and then ("Assertion 'm' failed at
   * pulse/thread-mainloop.c").
   */
  hasCrashed: () => boolean;
  close: () => Promise<void>;
}
type Items = [surah_from: number, ayah_from: number, surah_to: number, ayah_to: number];
export type HeardFile = HeardTone & { name: string };

export interface Options {
  file_ms?: number;
  special?: Record<string, Sound>;
  /** Runs in the page before anything else. */
  init?: () => void;
}

export async function sitDown(
  kind: Kind,
  tones: Tones,
  { file_ms = 700, special = {}, init }: Options = {},
): Promise<Listener> {
  const bench = await openBench({ tones, file_ms, special });
  const ears = await openEars();
  // Playwright leaves its folders behind when a run is broken off.
  process.env.TMPDIR = tones.folder;
  const browser = await launch(kind, ears.env);
  const context = await browser.newContext();
  const page = await context.newPage();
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
    hasCrashed: () => hasCrashed,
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
    async another() {
      const tab = await context.newPage();
      await tab.goto(`${bench.origin}/?empty`);
      await tab.waitForFunction(() => "bench" in window);
      return tab;
    },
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
