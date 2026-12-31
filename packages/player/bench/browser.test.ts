// The player in real browsers: what comes out of them, not what they say of it.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Page } from "playwright-core";

import { KINDS, sitDown, type HeardFile, type Kind, type Listener } from "./listener";
import type { BenchPage } from "./page";
import { pitchOf } from "./server";
import { makeTones, type Tones } from "./tones";

let tones: Tones;
beforeAll(async () => {
  if (KINDS.length > 0) tones = await makeTones();
}, 30_000);
afterAll(async () => {
  await tones?.close();
});

/** The files in the order in which they began. A file in two pieces is there twice. */
const names = (heard: HeardFile[]): string[] => heard.map(({ name }) => name);
/** The same by their pitch, where more files are heard than there are pitches. */
const pitches = (heard: HeardFile[]): number[] => heard.map(({ pitch }) => pitch);

/** WebKit for Linux loses up to a tenth of a second at the end of a file, and Chrome nothing. */
function expectWhole(heard: HeardFile[], file_ms: number): void {
  const lost = 120 / file_ms;
  for (const { name, from, to } of heard) {
    expect({ name, from: from < 0.1, to: to > 0.93 - lost }).toEqual({
      name,
      from: true,
      to: true,
    });
  }
}

/** How long nothing was heard between one and the next. Below zero: two sounded at once. */
const gaps = (heard: HeardFile[]): number[] =>
  heard.slice(1).map((next, at) => {
    const last = heard[at] as HeardFile;
    // A window of 40 ms still hears a sound that is over.
    return Math.round(next.at_ms - last.at_ms - last.length_ms) - 20;
  });
/**
 * A recorder on a busy machine is off by as much, and WebKit for Linux lets go of the old sound a
 * moment after it began the new one. A second voice would be there for much longer.
 */
const BLUR_MS = 60;
/** Longer than a gap ever was on a busy machine, and much shorter than a pause in these tests. */
const NO_PAUSE_MS = 700;

function expectInTurn(heard: HeardFile[]): void {
  for (const gap of gaps(heard)) expect(gap).toBeGreaterThan(-BLUR_MS - 1);
}

const SURAH_112 = [0, 1, 2, 3, 4].flatMap((ayah) =>
  ["ar", "en", "fr"].map((language) => `${language}/112/${ayah}-${ayah}`),
);
/** 2.6 MB with 128 kbit/s and 5.1 MB with 256. */
const LONG_MS = 160_000;
const arabic = (surah: number, ...ayahs: number[]): string[] =>
  ayahs.map((ayah) => `ar/${surah}/${ayah}-${ayah}`);

describe.each(KINDS)("%s", (kind: Kind) => {
  /** Each test has a browser, a sound output and a server of its own, so they run side by side. */
  const listen = (
    name: string,
    then: (me: Listener) => Promise<void>,
    options: Parameters<typeof sitDown>[2] & { only?: Kind; seconds?: number } = {},
  ): void => {
    const run = options.only && options.only !== kind ? test.skip : test.concurrent;
    async function once(times: number): Promise<void> {
      const me = await sitDown(kind, tones, options);
      try {
        await then(me);
        expect(me.complaints).toEqual([]);
        return;
      } catch (error) {
        if (!me.hasCrashed() || times === 3) {
          console.log(`${kind}, ${name}:`, me.bench.lines, await me.heard());
          throw error;
        }
      } finally {
        await me.close();
      }
      console.warn(`${kind} crashed in "${name}". Once more.`);
      return once(times + 1);
    }
    run(name, () => once(1), (options.seconds ?? 60) * 1_000);
  };

  describe("one file after the other (PB-22)", () => {
    listen("a whole Surah in three languages, each file whole and once", async (me) => {
      await me.open(["ar", "en", "fr"], [112, 1, 112, 4], [0, 0]);
      await me.press("play");
      await me.sees("finished", 40_000);
      const heard = await me.heard();
      expect(names(heard)).toEqual(SURAH_112);
      expectWhole(heard, 700);
      expectInTurn(heard);
      for (const gap of gaps(heard)) expect(gap).toBeLessThan(NO_PAUSE_MS);
      // The English is announced as twice as loud, and evened out before its first moment.
      for (const { name, gain, gain_at_first } of heard) {
        const wanted = name.startsWith("en") ? 0.5 : 1;
        expect(gain).toBeCloseTo(wanted, 1);
        expect(gain_at_first).toBeLessThan(wanted * 1.25);
      }
      // One element, and what it was given came from the memory from the second file on.
      expect(await me.page.locator("audio").count()).toBe(1);
      expect(me.bench.asked).toEqual(SURAH_112);
    });

    listen("joined Ayahs without a pause, the others with two seconds", async (me) => {
      await me.open(["ar", "en"], [114, 1, 114, 5], [2_000, 2_000]);
      await me.press("play");
      await me.sees("finished", 40_000);
      const heard = await me.heard();
      expect(names(heard)).toEqual([
        ...["ar/114/0-0", "en/114/0-0", "ar/114/1-1", "en/114/1-1"],
        ...[...arabic(114, 2, 3, 4), "en/114/2-4"],
        ...["ar/114/5-5", "en/114/5-5"],
      ]);
      expectWhole(heard, 700);
      gaps(heard).forEach((gap, at) => {
        const isJoined = at === 4 || at === 5;
        expect(gap).toBeGreaterThan(isJoined ? -BLUR_MS - 1 : 2_000 - BLUR_MS - 1);
        expect(gap).toBeLessThan(isJoined ? NO_PAUSE_MS : 2_000 + 2 * NO_PAUSE_MS);
      });
    });

    listen("ten seconds between two passages", async (me) => {
      await me.open(["ar", "en"], [112, 3, 112, 4], [500, 10_000]);
      await me.press("play");
      await me.sees("finished", 40_000);
      const heard = await me.heard();
      expect(names(heard)).toEqual(["ar/112/3-3", "en/112/3-3", "ar/112/4-4", "en/112/4-4"]);
      const [, between = 0] = gaps(heard);
      expect(between).toBeGreaterThan(10_000 - BLUR_MS - 1);
      expect(between).toBeLessThan(10_000 + NO_PAUSE_MS);
    });

    listen(
      "long files, each from its beginning (S85)",
      async (me) => {
        // Short, long, long, short: what follows a long file matters as much.
        await me.open(["ar"], [112, 1, 112, 4], [0, 0]);
        await me.press("play");
        const toTheEnd = async (name: string): Promise<void> => {
          await me.reads(name, 30_000);
          await Bun.sleep(2_500);
          await me.send({ type: "seek_file", ms: LONG_MS - 2_500 });
        };
        await toTheEnd("ar/112/1-1");
        await toTheEnd("ar/112/2-2");
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 0, 1, 1, 2, 2, 3, 4));
        const [, one, one_end, two, two_end] = heard as [
          ...[HeardFile, HeardFile, HeardFile, HeardFile, HeardFile],
        ];
        for (const { from, to, length_ms } of [one, two]) {
          expect(from).toBeLessThan(0.02);
          expect(to).toBeLessThan(0.06);
          expect(length_ms).toBeGreaterThan(2_000);
        }
        for (const { from, to } of [one_end, two_end]) {
          expect(from).toBeGreaterThan(0.95);
          expect(to).toBeGreaterThan(0.97);
        }
        expectInTurn(heard);
        const between = gaps(heard);
        console.log(
          `${kind}: gap before a long file ${between[0]} and ${between[2]} ms,`,
          `after one ${between[4]} ms, between short ones ${between[5]} ms`,
        );
        for (const at of [0, 2, 4, 5]) expect(between[at]).toBeLessThan(NO_PAUSE_MS);
      },
      {
        file_ms: 2_000,
        special: {
          "ar/112/1-1": { ms: LONG_MS, kbps: 128 },
          "ar/112/2-2": { ms: LONG_MS, kbps: 256 },
        },
        seconds: 90,
      },
    );

    listen("a passage that repeats is not fetched again", async (me) => {
      await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
      await me.send({ type: "repeat", repeat: { mode: "passage", times: 3 } });
      await me.press("play");
      await me.sees("finished", 40_000);
      const heard = await me.heard();
      expect(names(heard)).toEqual(arabic(112, 2, 2, 2, 3));
      expectWhole(heard, 700);
      expect(me.bench.asked.length).toBeLessThanOrEqual(3);
    });
  });

  describe("the next file is there when it is needed (PB-27)", () => {
    listen(
      "on a slow line, of which it takes nothing from the file that is heard",
      async (me) => {
        // A file of 48 kB comes in 2 s, and is read in 6 s.
        me.bench.line = { wait_ms: 1_000, bytes_per_s: 24_000 };
        await me.open(["ar"], [112, 2, 112, 4], [0, 0]);
        await me.press("play");
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 2, 3, 4));
        for (const gap of gaps(heard)) expect(gap).toBeLessThan(NO_PAUSE_MS);
        const [first = 0, , ...rest] = me.bench.asked_at;
        const next = me.bench.asked_at[me.bench.asked.indexOf("ar/112/3-3")] ?? 0;
        expect(rest.length).toBeGreaterThan(0);
        expect(next - first).toBeGreaterThan(2_000);
      },
      { file_ms: 6_000 },
    );

    listen(
      "and what was heard does not stay in memory",
      async (me) => {
        await me.open(["ar", "en"], [112, 1, 112, 4], [100, 100]);
        await me.press("play");
        await me.sees("finished", 40_000);
        // The last file, one that was fetched ahead, and a silence.
        expect(
          await me.page.evaluate(() => (window as unknown as { kept: Set<string> }).kept.size),
        ).toBeLessThanOrEqual(3);
      },
      { init: countKept },
    );
  });

  describe("the hand on it (PB-5)", () => {
    listen(
      "both bars, playing and at rest",
      async (me) => {
        await me.open(["ar"], [112, 1, 112, 4], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/0-0");
        await Bun.sleep(500);
        await me.send({ type: "seek_file", ms: 2_000 });
        await me.reads("ar/112/1-1");
        await Bun.sleep(500);
        // The start of Ayah 3 is nearest.
        await me.send({ type: "seek_surah", ms: 9_300 });
        await me.reads("ar/112/3-3");
        await Bun.sleep(500);
        await me.press("pause");
        await me.send({ type: "seek_file", ms: 1_500 });
        expect((await me.view()).file_ms?.at).toBe(1_500);
        await Bun.sleep(500);
        await me.press("play");
        await me.sees("finished", 40_000);

        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 0, 0, 1, 3, 3, 4));
        const [first, jumped, , whole, half, last] = heard as [
          HeardFile,
          HeardFile,
          HeardFile,
          HeardFile,
          HeardFile,
          HeardFile,
        ];
        expect(first.from).toBeLessThan(0.05);
        expect(first.to).toBeLessThan(0.6);
        // The pitch tells a place to a tenth of the file.
        const isAt = (from: number, ms: number): void => {
          expect(from * 3_000).toBeGreaterThan(ms - 350);
          expect(from * 3_000).toBeLessThan(ms + 350);
        };
        isAt(jumped.from, 2_000);
        expect(jumped.to).toBeGreaterThan(0.93);
        expect(whole.from).toBeLessThan(0.05);
        isAt(half.from, 1_500);
        expect(half.to).toBeGreaterThan(0.93);
        expectWhole([last], 3_000);
        expectInTurn(heard);
      },
      { file_ms: 3_000 },
    );

    listen(
      "the very end of a file leads to the next, not to its start",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.sees("paused");
        await me.send({ type: "seek_file", ms: 2_000 });
        await me.press("play");
        await me.reads("ar/112/3-3");
        await Bun.sleep(300);
        await me.press("pause");
        await me.send({ type: "seek_file", ms: 99_000 });
        await me.press("play");
        await me.sees("finished");
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 3));
        expect(heard[0]?.to).toBeLessThan(0.6);
      },
      { file_ms: 2_000 },
    );

    listen(
      "a place that was asked for does not stick to the next file",
      async (me) => {
        // The jump comes while the browser knows nothing of the file yet.
        me.bench.line = { wait_ms: 1_500, bytes_per_s: 200_000 };
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.sees("paused");
        await me.send({ type: "seek_file", ms: 1_500 });
        await me.press("next");
        await me.press("play");
        await me.sees("finished");
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 3));
        expectWhole(heard, 2_000);
      },
      { file_ms: 2_000 },
    );

    listen(
      "goes on where it was paused",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 2], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await Bun.sleep(700);
        await me.press("pause");
        await me.sees("paused");
        await Bun.sleep(700);
        await me.press("play");
        await me.sees("finished");
        const [before, after] = (await me.heard()) as [HeardFile, HeardFile];
        expect(before.to).toBeGreaterThan(0.2);
        expect(after.from).toBeGreaterThan(before.to - 0.15);
        expect(after.from).toBeLessThan(before.to + 0.15);
        expect(after.to).toBeGreaterThan(0.9);
      },
      { file_ms: 2_000 },
    );

    listen("fifty quick taps on next", async (me) => {
      await me.open(["ar"], [2, 1, 2, 100], [0, 0]);
      await me.press("play");
      await me.reads("ar/2/0-0");
      await me.page.evaluate(async () => {
        for (let taps = 0; taps < 50; taps++) {
          document.getElementById("next")?.click();
          await new Promise((done) => setTimeout(done, 15 + (taps % 5) * 10));
        }
      });
      const { passage } = await me.view();
      expect(passage).toEqual({ from: 50, to: 50 });
      await me.reads("ar/2/52-52");
      await Bun.sleep(300);
      await me.press("pause");
      const heard = await me.heard();
      expectInTurn(heard);
      expect(pitches(heard).slice(-3)).toEqual(arabic(2, 50, 51, 52).map(pitchOf));
      expectWhole(heard.slice(-3, -1), 700);
      expect(await me.page.locator("audio").count()).toBe(1);
    });
  });

  describe("what goes wrong (PB-31)", () => {
    listen("a file that is missing for a moment is heard after all", async (me) => {
      me.bench.faults.set("ar/112/2-2", { kind: "missing", times: 2 });
      await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
      await me.press("play");
      await me.sees("finished", 40_000);
      expect(names(await me.heard())).toEqual(arabic(112, 2, 3));
    });

    listen("a file that is gone stops it, until the listener skips", async (me) => {
      me.bench.faults.set("ar/112/3-3", { kind: "missing" });
      await me.open(["ar"], [112, 2, 112, 4], [0, 0]);
      await me.press("play");
      await me.sees("waiting");
      await me.sees("stuck", 20_000);
      expect(await me.view()).toMatchObject({
        trouble: { kind: "file", stuck: true, language: "ar", from: 3 },
      });
      expect(names(await me.heard())).toEqual(arabic(112, 2));
      await me.send({ type: "skip" });
      await me.sees("finished");
      expect(names(await me.heard())).toEqual(arabic(112, 2, 4));
    });

    listen("a file that lacks its end never counts as heard", async (me) => {
      me.bench.faults.set("ar/112/3-3", { kind: "short" });
      await me.open(["ar"], [112, 2, 112, 4], [0, 0]);
      await me.press("play");
      await me.sees("stuck", 30_000);
      expect(await me.view()).toMatchObject({
        passage: { from: 3 },
        trouble: { kind: "file", stuck: true },
      });
      const heard = await me.heard();
      expect(names(heard)).not.toContain("ar/112/4-4");
    });

    listen(
      "a file that lacked its end once is fetched anew, and the rest is heard",
      async (me) => {
        me.bench.faults.set("ar/112/3-3", { kind: "short", times: 1 });
        await me.open(["ar"], [112, 2, 112, 4], [0, 0]);
        await me.press("play");
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 2, 3, 3, 4));
        expectCovered(heard.slice(1, 3), 3_000);
      },
      { file_ms: 3_000 },
    );

    listen(
      "a file that jumps ahead by itself is taken up again where it was",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await Bun.sleep(1_000);
        await me.toElement((audio) => (audio.currentTime = 3));
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(names(heard).at(-1)).toBe("ar/112/3-3");
        const [first, last] = [heard[0], heard.at(-2)] as [HeardFile, HeardFile];
        expect(first.to).toBeLessThan(0.5);
        expect(last.from).toBeLessThan(first.to + 0.15);
        expect(last.to).toBeGreaterThan(0.93);
      },
      { file_ms: 4_000 },
    );

    listen("a file that failed before anybody wanted it is simply tried again", async (me) => {
      me.bench.faults.set("ar/112/2-2", { kind: "missing" });
      await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
      await me.page.waitForFunction(() => document.querySelector("audio")?.error);
      me.bench.faults.clear();
      await me.press("play");
      await me.sees("finished");
      expect(names(await me.heard())).toEqual(arabic(112, 2, 3));
      expect((await me.shown()).map(({ status }) => status)).not.toContain("waiting");
    });

    listen(
      "a line that breaks in the middle of a file",
      async (me) => {
        // The first file is played while it comes, and so is the one after a jump.
        me.bench.faults.set("ar/112/2-2", { kind: "cut", times: 1 });
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(new Set(names(heard))).toEqual(new Set(arabic(112, 2, 3)));
        expectCovered(
          heard.filter(({ name }) => name === "ar/112/2-2"),
          6_000,
        );
      },
      { file_ms: 6_000 },
    );

    listen(
      "a file that comes slower than it is read is heard in pieces, and to its end",
      async (me) => {
        // It is read with 8 kB in a second.
        me.bench.faults.set("ar/112/2-2", { kind: "slow", bytes_per_s: 5_000 });
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.sees("finished", 40_000);
        const heard = await me.heard();
        expect(names(heard).at(-1)).toBe("ar/112/3-3");
        const pieces = heard.filter(({ name }) => name === "ar/112/2-2");
        expectCovered(pieces, 6_000);
        // While it stands still the page says so, and nobody gives it up.
        const said = (await me.shown()).filter(({ of }) => of === "ar/112/2-2");
        const loads = said.filter(({ status }) => status === "loading");
        expect(loads.length).toBeGreaterThanOrEqual(pieces.length);
        expect(said.some(({ status }) => status === "waiting")).toBe(false);
      },
      { file_ms: 6_000 },
    );

    listen(
      "a file of which nothing more comes is given up after a while",
      async (me) => {
        me.bench.faults.set("ar/112/2-2", { kind: "stalls", times: 1 });
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        // WebKit does not even begin with the half that came.
        if (kind === "Chrome") {
          await me.reads("ar/112/2-2");
          await me.sees("loading", 20_000);
        }
        await me.sees("waiting", 25_000);
        await me.sees("finished", 60_000);
        const heard = await me.heard();
        expect(names(heard).at(-1)).toBe("ar/112/3-3");
        expectCovered(
          heard.filter(({ name }) => name === "ar/112/2-2"),
          16_000,
        );
      },
      { file_ms: 16_000, seconds: 120 },
    );

    listen(
      "a minute without a network",
      async (me) => {
        await me.open(["ar", "en"], [112, 1, 113, 2], [0, 0]);
        await me.press("play");
        await me.reads("en/112/1-1");
        await me.page.context().setOffline(true);
        await me.sees("waiting", 30_000);
        await Bun.sleep(60_000);
        expect(await me.view()).toMatchObject({ playing: true });
        await me.page.context().setOffline(false);
        await me.sees("playing", 70_000);
        await me.sees("finished", 60_000);
        const heard = await me.heard();
        const both = (surah: number, ...ayahs: number[]): string[] =>
          ayahs.flatMap((ayah) => ["ar", "en"].map((one) => `${one}/${surah}/${ayah}-${ayah}`));
        const all = [...both(112, 0, 1, 2, 3, 4), ...both(113, 0, 1, 2)];
        expect(pitches(heard)).toEqual(all.map(pitchOf));
        expectInTurn(heard);
      },
      { seconds: 200 },
    );
  });

  describe("only when somebody wants it, and the page knows (PB-27)", () => {
    listen(
      "no tap, no sound, and the page says so",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        // Sent by a script: nobody has touched the page. First without an answer, then with a file.
        for (let tries = 0; tries < 2; tries++) {
          await me.send({ type: "play" });
          await Bun.sleep(300);
          expect(await me.view()).toMatchObject({ status: "paused", playing: false });
        }
        expect(await me.heard()).toEqual([]);
        await me.press("play");
        await me.sees("finished");
        expect(names(await me.heard())).toEqual(arabic(112, 2, 3));
      },
      { init: refusesOnce },
    );

    listen("a tap before the answers are there still allows the sound", async (me) => {
      await me.page.route("**/api/**", async (route) => {
        await Bun.sleep(4_000);
        await route.continue();
      });
      await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
      await me.press("play");
      await Bun.sleep(1_000);
      expect(await me.view()).toMatchObject({ status: "loading", playing: true });
      // Awake, though there is nothing to hear.
      expect(await me.page.locator("audio").evaluate((one: HTMLAudioElement) => one.paused)).toBe(
        false,
      );
      expect(await me.heard()).toEqual([]);
      await me.sees("finished");
      expect(names(await me.heard())).toEqual(arabic(112, 2, 3));
    });

    listen("a page that waits for another Surah stays awake", async (me) => {
      await me.open(["ar"], [112, 4, 113, 1], [0, 0]);
      await me.page.route("**/api/ar/114", async (route) => {
        await Bun.sleep(3_000);
        await route.continue();
      });
      await me.press("play");
      await me.reads("ar/112/4-4");
      const setup = [["ar"], [112, 4, 114, 1], [0, 0]] as const;
      await me.page.evaluate(([one, two, three]) => {
        const { send, setupOf } = (window as unknown as { bench: BenchPage }).bench;
        send({ type: "setup", setup: setupOf([...one], [...two], [...three]) });
        send({ type: "go", item: 0, surah: 114, ayah: 1 });
      }, setup);
      await Bun.sleep(1_500);
      expect(await me.view()).toMatchObject({ status: "loading", surah: 114 });
      expect(await me.page.locator("audio").evaluate((one: HTMLAudioElement) => one.paused)).toBe(
        false,
      );
      await me.sees("finished", 20_000);
      expect(names(await me.heard()).slice(-2)).toEqual(arabic(114, 0, 1));
    });

    listen("a call while the answers are on their way", async (me) => {
      await me.page.route("**/api/**", async (route) => {
        await Bun.sleep(2_000);
        await route.continue();
      });
      await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
      await me.press("play");
      await Bun.sleep(500);
      await me.toElement((audio) => audio.pause());
      await me.sees("paused");
      await Bun.sleep(1_500);
      expect(await me.heard()).toEqual([]);
      expect((await me.view()).playing).toBe(false);
    });

    listen(
      "a call stops it, and only the listener goes on",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [3_000, 3_000]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await Bun.sleep(500);
        // What a browser does when the system takes the sound, and gives it back.
        await me.toElement((audio) => audio.pause());
        await me.sees("paused", 1_000);
        await me.toElement((audio) => void audio.play());
        await Bun.sleep(700);
        expect((await me.view()).playing).toBe(false);
        expect(await me.heard()).toHaveLength(1);
        await me.press("play");
        // The same in a silence between two files.
        await me.page.waitForFunction(
          () => (document.querySelector("audio") as HTMLAudioElement).duration === 3,
        );
        await me.toElement((audio) => audio.pause());
        await me.sees("paused", 1_000);
        await Bun.sleep(2_500);
        await me.press("play");
        await me.sees("finished");
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 2, 2, 3));
        expect((heard[1] as HeardFile).from).toBeGreaterThan((heard[0] as HeardFile).to - 0.15);
      },
      { file_ms: 2_000 },
    );

    listen(
      "a page that is left keeps the place, and does not play on",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await Bun.sleep(800);
        await me.page.goto(`${me.bench.origin}/away`);
        const kept = await me.page.evaluate(() => localStorage.getItem("qp.bench.position"));
        // By the clock alone it would be written only after five seconds.
        expect(JSON.parse(kept ?? "null")).toMatchObject({ surah: 112, ayah: 2, reciter: "ar" });
        expect((JSON.parse(kept ?? "null") as { offset_ms: number }).offset_ms).toBeGreaterThan(
          400,
        );
        await Bun.sleep(1_500);
        expect(names(await me.heard())).toEqual(arabic(112, 2));
      },
      { file_ms: 2_000 },
    );

    listen(
      "a page that was left and comes back is at rest",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await Bun.sleep(300);
        await me.page.goto(`${me.bench.origin}/away`);
        await Bun.sleep(500);
        const { length } = await me.heard();
        await me.page.evaluate(() => history.back());
        await me.page.waitForFunction(() => "bench" in window);
        await Bun.sleep(1_000);
        expect(await me.view()).toMatchObject({ status: "paused", playing: false });
        expect(await me.heard()).toHaveLength(length);
        await me.press("play");
        await me.sees("finished");
        expect(names(await me.heard())).toEqual(arabic(112, 2, 2, 3));
      },
      // The test WebKit makes the page anew instead.
      { file_ms: 2_000, only: "Chrome" },
    );

    listen(
      "two tabs do not sound at once (S86)",
      async (me) => {
        const other = await me.another();
        const inTab = (page: Page, surah: number): Promise<void> =>
          page.evaluate((one) => {
            const { send, setupOf } = (window as unknown as { bench: BenchPage }).bench;
            send({ type: "open", setup: setupOf(["ar"], [one, 1, one, 5], [0, 0]) });
          }, surah);
        const status = (page: Page): Promise<string> =>
          page.evaluate(() => (window as unknown as { bench: BenchPage }).bench.view().status);
        const isPlaying = (page: Page): Promise<unknown> =>
          page.waitForFunction(
            () => (window as unknown as { bench: BenchPage }).bench.view().status === "playing",
          );
        await inTab(me.page, 105);
        await inTab(other, 105);
        await other.evaluate(() =>
          (window as unknown as { bench: BenchPage }).bench.send({
            type: "go",
            item: 0,
            surah: 105,
            ayah: 4,
          }),
        );
        await me.press("play");
        await isPlaying(me.page);
        await Bun.sleep(1_000);
        await other.click("#play");
        await isPlaying(other);
        await me.sees("paused", 1_000);
        // The first one waits for the listener, and then it is the other that stops.
        await Bun.sleep(1_500);
        expect(await status(me.page)).toBe("paused");
        await me.press("play");
        await me.sees("playing");
        await other.waitForFunction(
          () => (window as unknown as { bench: BenchPage }).bench.view().status === "paused",
        );
        await Bun.sleep(500);
        // Both at once: exactly one goes on.
        await me.press("pause");
        await Promise.all([me.page, other].map((page) => page.click("#play")));
        await Bun.sleep(1_500);
        const both = [await status(me.page), await status(other)];
        expect(both.toSorted()).toEqual(["paused", "playing"]);
        await Bun.sleep(1_000);
        expect([await status(me.page), await status(other)]).toEqual(both);
      },
      { file_ms: 15_000 },
    );

    listen("events that come late, twice or for nothing", async (me) => {
      await me.open(["ar", "en", "fr"], [112, 1, 112, 4], [0, 300]);
      await me.press("play");
      await me.toElement((audio) => {
        const types = ["ended", "error", "pause", "play", "playing", "timeupdate", "waiting"];
        let at = 0;
        setInterval(() => audio.dispatchEvent(new Event(types[at++ % types.length] ?? "")), 7);
        for (const type of types)
          audio.addEventListener(type, ({ isTrusted }) => {
            if (isTrusted) setTimeout(() => audio.dispatchEvent(new Event(type)), 40);
          });
      });
      await me.sees("finished", 40_000);
      const heard = await me.heard();
      expect(names(heard)).toEqual(SURAH_112);
      expectWhole(heard, 700);
      expect((await me.shown()).filter(({ status }) => status === "waiting")).toEqual([]);
    });
  });

  describe("volume (PB-28)", () => {
    listen(
      "is not touched where it only seems to work",
      async (me) => {
        expect((await me.view()).can_set_volume).toBe(false);
        await me.open(["en"], [112, 2, 112, 2], [0, 0]);
        await me.press("play");
        await me.sees("finished");
        expect((await me.heard())[0]?.gain).toBeCloseTo(1, 1);
      },
      { init: takesTheVolumeBack },
    );

    listen(
      "of the listener, while a file is heard",
      async (me) => {
        expect((await me.view()).can_set_volume).toBe(true);
        await me.open(["ar"], [112, 2, 112, 3], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        await me.send({ type: "volume", volume: 25 });
        await me.sees("finished");
        const heard = await me.heard();
        expect(names(heard)).toEqual(arabic(112, 2, 3));
        for (const { gain } of heard) expect(gain).toBeCloseTo(0.25, 1);
      },
      { file_ms: 1_500 },
    );

    listen(
      "stays as it was set, also if the browser changes it",
      async (me) => {
        await me.open(["ar"], [112, 2, 112, 2], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        for (const volume of [0, 0.5, 0]) {
          await Bun.sleep(400);
          await me.page
            .locator("audio")
            .evaluate((audio: HTMLAudioElement, to) => (audio.volume = to), volume);
        }
        await me.sees("finished");
        const heard = await me.heard();
        // For a moment it may have been quiet, but no longer.
        for (const { gain } of heard) expect(gain).toBeGreaterThan(0.85);
        expectCovered(heard, 2_500);
      },
      { file_ms: 2_500 },
    );
  });

  describe("the lock screen (PB-27)", () => {
    listen(
      "shows what is read, and its buttons work",
      async (me) => {
        const lock = (): Promise<Shown> =>
          me.page.evaluate(() => {
            const { metadata, playbackState } = navigator.mediaSession;
            const { place } = window as unknown as Controls;
            const icon = metadata?.artwork[0]?.src ?? null;
            return { title: metadata?.title ?? null, icon, playbackState, place };
          });
        const press = (action: string, details: object = {}): Promise<void> =>
          me.page.evaluate(
            ([name, more]) => (window as unknown as Controls).buttons[name]?.(more),
            [action, details] as const,
          );
        await me.open(["ar", "en"], [112, 2, 112, 4], [0, 0]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        expect(await lock()).toMatchObject({ title: "112:2", playbackState: "playing" });
        expect((await lock()).icon).toEndWith("/icon.png");
        expect((await lock()).place).toMatchObject({ duration: 2, playbackRate: 1 });
        await press("nexttrack");
        await me.reads("ar/112/3-3", 1_000);
        expect((await lock()).title).toBe("112:3");
        await press("pause");
        await me.sees("paused");
        expect((await lock()).playbackState).toBe("paused");
        await press("seekto", { seekTime: 1 });
        expect((await lock()).place?.position).toBe(1);
        await press("play");
        await me.reads("ar/112/3-3");
        await press("previoustrack");
        await me.reads("ar/112/2-2", 1_000);
        expect(
          await me.page.evaluate(() => {
            const { buttons } = window as unknown as Controls;
            return [buttons.seekbackward, buttons.seekforward];
          }),
        ).toEqual([null, null]);
      },
      { file_ms: 2_000, init: rememberControls },
    );

    listen(
      "shows no place that runs on while nothing is heard",
      async (me) => {
        const place = (): Promise<MediaPositionState | null> =>
          me.page.evaluate(() => (window as unknown as Controls).place);
        await me.open(["ar"], [112, 2, 112, 3], [3_000, 3_000]);
        await me.press("play");
        await me.reads("ar/112/2-2");
        expect(await place()).toMatchObject({ duration: 2 });
        await me.page.waitForFunction(
          () => (document.querySelector("audio") as HTMLAudioElement).duration === 3,
        );
        expect(await me.view()).toMatchObject({ status: "playing", heard: false });
        await Bun.sleep(1_500);
        expect(await place()).toBeNull();
        await me.page.waitForFunction(
          () => (window as unknown as { bench: BenchPage }).bench.view().heard,
        );
        expect(await place()).toMatchObject({ duration: 2 });
        expect((await place())?.position).toBeLessThan(0.3);
        await me.sees("finished");
      },
      { file_ms: 2_000, init: rememberControls },
    );
  });
});

/**
 * All of a file was heard, in as many pieces as it took, and little of it twice. The pitch tells a
 * place only to a tenth of the file, so the lengths have to add up as well.
 */
function expectCovered(all: HeardFile[], file_ms: number): void {
  // On a very busy machine Chrome lets 30 ms of the start out before it is at the place.
  const pieces = all.filter(({ length_ms, from }, at) => at === 0 || length_ms > 60 || from > 0.05);
  expect(pieces[0]?.from).toBeLessThan(0.1);
  expect(pieces.at(-1)?.to).toBeGreaterThan(0.9);
  pieces.slice(1).forEach(({ from }, at) => {
    const { to } = pieces[at] as HeardFile;
    expect(from).toBeLessThan(to + 0.15);
    expect(from).toBeGreaterThan(to - 0.2);
  });
  const sum = pieces.reduce((ms, { length_ms }) => ms + length_ms, 0);
  expect(sum).toBeGreaterThan(file_ms - 150 * pieces.length);
  expect(sum).toBeLessThan(file_ms + 500 * pieces.length);
}

interface Controls {
  buttons: Record<string, ((details: object) => void) | null>;
  place: MediaPositionState | null;
}
interface Shown {
  title: string | null;
  icon: string | null;
  playbackState: string;
  place: MediaPositionState | null;
}

// ------------------------------------------------------------ what other browsers do

/** WebKit without a display lets everything play. A phone does not without a tap. */
function refusesOnce(): void {
  const { play } = HTMLMediaElement.prototype;
  let isTapped = false;
  addEventListener("pointerdown", () => (isTapped = true), true);
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (isTapped) return play.call(this);
    return Promise.reject(new DOMException("no tap", "NotAllowedError"));
  };
}

/** As an iPhone since iOS 15: first it says yes. */
function takesTheVolumeBack(): void {
  let volume = 1;
  Object.defineProperty(HTMLMediaElement.prototype, "volume", {
    get: () => volume,
    set(to: number) {
      volume = to;
      setTimeout(() => (volume = 1), 5);
    },
  });
}

/** The addresses of files in memory that nobody gave back. */
function countKept(): void {
  const kept = new Set<string>();
  Object.assign(window, { kept });
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (file) => {
    const url = createObjectURL.call(URL, file);
    kept.add(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    kept.delete(url);
    revokeObjectURL.call(URL, url);
  };
}

function rememberControls(): void {
  const all = window as unknown as Controls;
  all.buttons = {};
  all.place = null;
  const session = navigator.mediaSession;
  session.setActionHandler = (action, handler) => {
    all.buttons[action] = handler as Controls["buttons"][string] | null;
  };
  session.setPositionState = (place) => {
    all.place = place ?? null;
  };
}
