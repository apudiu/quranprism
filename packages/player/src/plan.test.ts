import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ayahsOf, faultIn, readPosition, readSetup } from "./check";
import type { Setup } from "./contracts";
import { gainOf } from "./gain";
import { partsOf, planOf, voiceOf } from "./plan";
import type { Plan, Voice } from "./plan";
import { fakeAnswer } from "./testing";
import { joinedIn } from "./testing-setups";

const pauses = { pause_language_ms: 500, pause_passage_ms: 700 };
const part = (surah: number, from = 1, to = ayahsOf(surah)) => ({ item: 0, surah, from, to });
const voice = (language: string, surah: number, joined: { from: number; to: number }[] = []) =>
  voiceOf(language, fakeAnswer({ surah, language, slug: language, joined }));
const names = (plan: Plan) =>
  plan.passages.map(({ sounds }) => sounds.map((s) => `${s.language}${s.from}-${s.to}`).join(" "));

describe("passages", () => {
  it("plays the Arabic of joined Ayahs before their translation (PB-20)", () => {
    const voices = [voice("ar", 2), voice("en", 2, [{ from: 26, to: 27 }])];
    expect(names(planOf(voices, part(2, 25, 28), pauses))).toEqual([
      "ar25-25 en25-25",
      "ar26-26 ar27-27 en26-27",
      "ar28-28 en28-28",
    ]);
  });

  it("joins what two translations join differently", () => {
    const voices = [
      voice("ar", 2),
      voice("en", 2, [{ from: 26, to: 27 }]),
      voice("fr", 2, [{ from: 27, to: 28 }]),
    ];
    expect(names(planOf(voices, part(2, 27, 27), pauses))).toEqual([
      "ar26-26 ar27-27 ar28-28 en26-27 en28-28 fr26-26 fr27-28",
    ]);
  });

  it("extends an item to whole passages at both ends", () => {
    const joined = [
      { from: 2, to: 4 },
      { from: 6, to: 8 },
    ];
    const { passages } = planOf([voice("ar", 2), voice("en", 2, joined)], part(2, 3, 6), pauses);
    expect(passages.map(({ from, to }) => [from, to])).toEqual([
      [2, 4],
      [5, 5],
      [6, 8],
    ]);
  });

  it("reads the Bismillah once at the head, and never where there is none (PB-21)", () => {
    const heads = (surah: number, from = 1) =>
      planOf([voice("ar", surah), voice("en", surah)], part(surah, from), pauses).passages[0];
    expect(heads(2)).toMatchObject({ from: 0, to: 0, sounds: [{ from: 0 }, { from: 0 }] });
    expect(heads(2, 2)).toMatchObject({ from: 2 });
    expect(heads(1)).toMatchObject({ from: 1 });
    expect(heads(9)).toMatchObject({ from: 1 });
  });

  it("splits an item over its Surahs", () => {
    const items = [{ surah_from: 2, ayah_from: 250, surah_to: 4, ayah_to: 10 }];
    expect(partsOf({ items } as Setup)).toEqual([part(2, 250), part(3), part(4, 1, 10)]);
  });

  it("holds for any layers: smallest runs, nothing crossed, nothing missing", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(1, 9, 67, 78, 112).chain((surah) =>
          fc.record({
            surah: fc.constant(surah),
            layers: fc.array(joinedIn(surah), { minLength: 1, maxLength: 5 }),
            ends: fc.tuple(
              fc.integer({ min: 1, max: ayahsOf(surah) }),
              fc.integer({ min: 1, max: ayahsOf(surah) }),
            ),
          }),
        ),
        ({ surah, layers, ends }) => {
          const voices: Voice[] = layers.map((joined, at) => voice(`l${at}`, surah, joined));
          const [from, to] = [Math.min(...ends), Math.max(...ends)];
          const plan = planOf(voices, part(surah, from, to), pauses);
          const passages = plan.passages.filter((passage) => passage.from > 0);

          // They follow each other, and only the ends reach out of the item.
          passages.forEach((passage, at) => {
            if (at > 0) expect(passage.from).toBe((passages[at - 1]?.to ?? 0) + 1);
          });
          expect(passages[0]?.from).toBeLessThanOrEqual(from);
          expect(passages[0]?.to).toBeGreaterThanOrEqual(from);
          expect(passages.at(-1)?.from).toBeLessThanOrEqual(to);
          expect(passages.at(-1)?.to).toBeGreaterThanOrEqual(to);

          for (const passage of passages) {
            // Each language once and whole, in the order of the stack.
            expect([...new Set(passage.sounds.map(({ language }) => language))]).toEqual(
              voices.map(({ language }) => language),
            );
            for (const { language } of voices) {
              const ayahs = passage.sounds
                .filter((sound) => sound.language === language)
                .flatMap((sound) =>
                  Array.from({ length: sound.to - sound.from + 1 }, (_, at) => sound.from + at),
                );
              expect(ayahs).toEqual(
                Array.from({ length: passage.to - passage.from + 1 }, (_, at) => passage.from + at),
              );
            }
            // It could not be smaller: at each Ayah inside, some file goes on.
            for (let ayah = passage.from; ayah < passage.to; ayah++)
              expect(passage.sounds.some((s) => s.from <= ayah && s.to > ayah)).toBe(true);
          }
        },
      ),
    );
  });

  it("adds up to the timeline (PB-6)", () => {
    const plan = planOf([voice("ar", 112), voice("en", 112)], part(112, 1, 2), pauses);
    // Bismillah 2 x 1000, Ayah 1 2 x 1001, Ayah 2 2 x 1002, three pauses inside, two between.
    expect(plan.length_ms).toBe(2_000 + 2_002 + 2_004 + 3 * 500 + 2 * 700);
    expect(plan.passages.map(({ start_ms }) => start_ms)).toEqual([0, 3_200, 6_402]);
  });

  it("plans the longest Surahs in a few milliseconds", () => {
    const setup = { items: [{ surah_from: 2, ayah_from: 1, surah_to: 7, ayah_to: 206 }] } as Setup;
    const joined = [{ from: 26, to: 27 }];
    const voices = new Map(
      [2, 3, 4, 5, 6, 7].map((surah) => [
        surah,
        ["ar", "en", "fr", "fa", "bn"].map((language) => voice(language, surah, joined)),
      ]),
    );
    const run = () =>
      partsOf(setup).map((one) => planOf(voices.get(one.surah) ?? [], one, pauses).passages.length);
    run();
    const start = Date.now();
    for (let turn = 0; turn < 100; turn++) run();
    const each_ms = (Date.now() - start) / 100;
    // A phone is about five times slower.
    expect(each_ms).toBeLessThan(10);
  });
});

describe("what comes in", () => {
  const asked = { surah: 112, language: "en", slug: "en" };
  const good = fakeAnswer({ ...asked, joined: [{ from: 2, to: 3 }] });
  const [first, joined, last] = good.tracks as [
    (typeof good.tracks)[0],
    (typeof good.tracks)[0],
    (typeof good.tracks)[0],
  ];

  it("takes an answer that covers the Surah once and in order", () => {
    expect(faultIn(good, asked)).toBeNull();
  });

  it.each([
    ["a hole", { tracks: [first, last] }],
    ["an overlap", { tracks: [first, joined, joined, last] }],
    ["another order", { tracks: [joined, first, last] }],
    ["an end that is missing", { tracks: [first, joined] }],
    ["an Ayah too many", { tracks: [first, joined, { ...last, ayah_to: 5 }] }],
    ["nothing", { tracks: [] }],
    ["a file without length", { tracks: [first, joined, { ...last, duration_ms: 0 }] }],
    ["a file without address", { tracks: [first, joined, { ...last, url: "" }] }],
    ["another Surah", { surah: 111 }],
    ["another Reciter", { reciter: { ...good.reciter, slug: "other" } }],
    ["another language", { reciter: { ...good.reciter, language: "fr" } }],
  ])("refuses %s", (_, wrong) => {
    expect(faultIn({ ...good, ...wrong }, asked)).toBe("unsound");
  });

  it("refuses a Bismillah where there is none, and a translation without its words", () => {
    const nine = { surah: 9, language: "ar", slug: "ar" };
    expect(faultIn(fakeAnswer(nine), nine)).toBeNull();
    expect(faultIn(fakeAnswer({ ...nine, bismillah: true }), nine)).toBe("unsound");
    expect(faultIn({ ...good, tracks: [first, joined, { ...last, text: null }] }, asked)).toBe(
      "text",
    );
    expect(faultIn({ ...good, text_version: null }, asked)).toBe("text");
  });

  const setup: Setup = {
    items: [{ surah_from: 2, ayah_from: 250, surah_to: 3, ayah_to: 10 }],
    layers: [
      { language: "ar", volume_pct: 100 },
      { language: "en", volume_pct: 40 },
    ],
    reciters: { "2": { ar: "a", en: "e" } },
    pause_language_ms: 500,
    pause_passage_ms: 0,
  };
  const [ar, en] = setup.layers;

  it("reads a setup", () => {
    expect(readSetup(JSON.parse(JSON.stringify(setup)))).toEqual(setup);
  });

  it.each([
    ["Arabic second (PB-2)", { layers: [en, ar] }],
    ["a language twice", { layers: [ar, en, en] }],
    ["no language", { layers: [] }],
    ["a volume above 100", { layers: [{ language: "ar", volume_pct: 101 }] }],
    ["no item", { items: [] }],
    ["Surah 115", { items: [{ surah_from: 1, ayah_from: 1, surah_to: 115, ayah_to: 1 }] }],
    ["2:287", { items: [{ surah_from: 2, ayah_from: 287, surah_to: 3, ayah_to: 1 }] }],
    ["an item backwards", { items: [{ surah_from: 2, ayah_from: 5, surah_to: 2, ayah_to: 4 }] }],
    ["a pause above 10 s", { pause_language_ms: 10_001 }],
    ["no Reciters", { reciters: null }],
  ])("refuses a setup with %s", (_, wrong) => {
    expect(readSetup({ ...setup, ...wrong })).toBeNull();
  });

  it("reads a position (PB-11)", () => {
    const position = {
      item_index: 0,
      surah: 2,
      ayah: 255,
      language: "ar",
      reciter: "ar-1",
      offset_ms: 1_200,
      passage_from: 255,
      passage_to: 257,
      updated_at: "2026-12-31T00:00:00.000Z",
    };
    expect(readPosition({ ...position, more: 1 })).toEqual(position);
    expect(readPosition({ ...position, reciter: undefined })).toEqual({
      ...position,
      reciter: null,
    });
    // Half a passage, or one without its Ayah, is none: the passage starts anew (S70).
    const without = { ...position, passage_from: null, passage_to: null };
    for (const wrong of [
      { passage_from: undefined },
      { passage_to: undefined },
      { passage_from: 256 },
      { passage_from: 0 },
      { passage_to: 254 },
      { passage_to: 287 },
      { passage_from: "255" },
    ])
      expect(readPosition({ ...position, ...wrong })).toEqual(without);
    expect(readPosition({ ...position, ayah: 287 })).toBeNull();
    expect(readPosition({ ...position, offset_ms: -1 })).toBeNull();
    expect(readPosition("2:255")).toBeNull();
  });
});

describe("gain", () => {
  it("only turns down, then mixes (PB-4, PB-18, PB-28)", () => {
    expect(gainOf(-20, 100, 100)).toBe(1);
    expect(gainOf(-30, 100, 100)).toBe(1);
    expect(gainOf(-14, 100, 100)).toBeCloseTo(0.501, 3);
    expect(gainOf(-14, 50, 70)).toBeCloseTo(0.501 * 0.35, 3);
    expect(gainOf(-14, 0, 100)).toBe(0);
  });
});
