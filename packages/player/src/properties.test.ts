import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ayahsOf, hasBismillah } from "./check";
import type { Item, Setup } from "./contracts";
import { step } from "./machine";
import type { AskCommand, Event, NoAnswer } from "./state";
import { fakeAnswer } from "./testing";
import { Room, setupOf } from "./testing-room";

const FOREVER = 100 * 3_600_000;
const LANGUAGES = ["ar", "en", "fr", "fa", "bn"];

/** Joined runs that depend on nothing but a seed and the Reciter's Surah. */
function joinedBy(seed: number, name: string): { from: number; to: number }[] {
  let value = seed;
  for (const letter of name) value = (Math.imul(value, 31) + letter.charCodeAt(0)) >>> 0;
  const joined: { from: number; to: number }[] = [];
  for (let from = 1; from <= 300;) {
    value = (Math.imul(value, 1_103_515_245) + 12_345) >>> 0;
    const length = ((value >>> 16) % 4) + 1;
    if (length > 1) joined.push({ from, to: from + length - 1 });
    from += length;
  }
  return joined;
}

const apiOf =
  (seed: number) =>
  ({ surah, language, reciter }: AskCommand) => {
    const joined = joinedBy(seed, `${reciter}/${surah}`).map(({ from, to }) => ({
      from,
      to: Math.min(to, ayahsOf(surah)),
    }));
    // Some have no Bismillah of their own.
    const bismillah = hasBismillah(surah) && (seed + surah + reciter.length) % 3 > 0;
    return fakeAnswer({
      surah,
      language,
      slug: reciter,
      joined: language === "ar" ? [] : joined,
      bismillah,
    });
  };

const ayahIn = fc
  .constantFrom(1, 95, 97, 103, 108, 110, 112, 113, 114)
  .chain((surah) => fc.tuple(fc.constant(surah), fc.integer({ min: 1, max: ayahsOf(surah) })));

const item: fc.Arbitrary<Item> = ayahIn.chain(([surah_from, ayah_from]) =>
  fc
    .integer({ min: surah_from, max: Math.min(114, surah_from + 2) })
    .chain((surah_to) =>
      fc
        .integer({ min: surah_to === surah_from ? ayah_from : 1, max: ayahsOf(surah_to) })
        .map((ayah_to) => ({ surah_from, ayah_from, surah_to, ayah_to })),
    ),
);

const stack = (languages: string[]) =>
  fc
    .shuffledSubarray(languages, { minLength: 1 })
    // Arabic first if it is there (`PB-2`).
    .map((some) => [...some].sort((a, b) => Number(b === "ar") - Number(a === "ar")));

const pause = fc.constantFrom(0, 300, 1_250);

const setups: fc.Arbitrary<Setup> = fc
  .tuple(stack(LANGUAGES), fc.array(item, { minLength: 1, maxLength: 3 }), pause, pause)
  .map(([languages, items, pause_language_ms, pause_passage_ms]) => ({
    ...setupOf(languages, []),
    items,
    pause_language_ms,
    pause_passage_ms,
  }));

/**
 * What has to be heard, thought out a second time in the plainest way: grow a run of Ayahs
 * until no file crosses its ends.
 */
function expected(setup: Setup, api: ReturnType<typeof apiOf>): string[] {
  const story: string[] = [];
  for (const range of setup.items) {
    for (let surah = range.surah_from; surah <= range.surah_to; surah++) {
      const layers = setup.layers.map(({ language }) =>
        api({ type: "ask", n: 0, surah, language, reciter: `${language}-1` }),
      );
      const say = (files: string[][]) => {
        const read = files.filter((names) => names.length > 0);
        if (read.length === 0) return;
        if (story.length > 0) story.push(String(setup.pause_passage_ms));
        read.forEach((names, at) => {
          if (at > 0) story.push(String(setup.pause_language_ms));
          story.push(...names);
        });
      };
      const last = surah === range.surah_to ? range.ayah_to : ayahsOf(surah);
      let ayah = surah === range.surah_from ? range.ayah_from : 1;
      let isFirst = true;
      while (ayah <= last) {
        let [from, to] = [ayah, ayah];
        const inside = () =>
          layers.map(({ tracks }) => tracks.filter((t) => t.ayah_from <= to && t.ayah_to >= from));
        for (let size = -1; size !== to - from;) {
          size = to - from;
          for (const track of inside().flat()) {
            from = Math.min(from, track.ayah_from);
            to = Math.max(to, track.ayah_to);
          }
        }
        const name = (url: string) => url.split("?")[0] ?? "";
        if (isFirst && from === 1)
          say(layers.map(({ bismillah }) => (bismillah ? [name(bismillah.url)] : [])));
        say(inside().map((tracks) => tracks.map(({ url }) => name(url))));
        isFirst = false;
        ayah = to + 1;
      }
    }
  }
  return story.filter((piece) => piece !== "0");
}

const seeds = fc.integer({ min: 0, max: 1_000_000 });

describe("for any setup", () => {
  it("every Ayah is heard once in each language and item, whole, in order, with its pauses", async () => {
    await fc.assert(
      fc.property(setups, seeds, (setup, seed) => {
        const room = new Room(apiOf(seed)).start(setup);
        room.output.advance(FOREVER);
        expect(room.view.status).toBe("finished");
        expect(room.story).toEqual(expected(setup, apiOf(seed)));
      }),
      { numRuns: 1_000 },
    );
  });

  it("the timeline and what is heard give the same sum (PB-6)", async () => {
    await fc.assert(
      fc.property(setups, seeds, (setup, seed) => {
        const [first] = setup.items;
        if (!first) return;
        const one = {
          ...setup,
          items: [{ ...first, surah_to: first.surah_from, ayah_to: ayahsOf(first.surah_from) }],
        };
        const room = new Room(apiOf(seed)).start(one);
        const length = room.view.surah_ms?.length;
        // On the way the place on the bar is the time that went by.
        room.output.advance(1_700);
        const { file_ms, surah_ms } = room.view;
        if (file_ms && file_ms.at > 0) expect(surah_ms?.at).toBe(1_700);
        room.output.advance(FOREVER);
        const heard = room.output.heard.reduce(
          (sum, piece) =>
            sum + ("silence_ms" in piece ? piece.silence_ms : piece.to_ms - piece.from_ms),
          0,
        );
        expect(heard).toBe(length);
      }),
    );
  });

  it("a seek lands on the start of a passage, first language, offset 0 (PB-5)", async () => {
    await fc.assert(
      fc.property(setups, seeds, fc.nat(100_000), fc.nat(60_000), (setup, seed, ms, before) => {
        const room = new Room(apiOf(seed)).start(setup);
        room.output.advance(before);
        room.send({ type: "seek_surah", ms });
        const { reading, lines, surah_ms, file_ms } = room.view;
        const { plan } = room.state;
        expect(file_ms?.at).toBe(0);
        expect(reading?.track).toBe(lines.flatMap(({ tracks }) => tracks)[0]);
        const starts = plan?.passages.map(({ start_ms }) => start_ms) ?? [];
        expect(starts).toContain(surah_ms?.at);
        const nearest = Math.min(...starts.map((start) => Math.abs(start - ms)));
        expect(Math.abs((surah_ms?.at ?? 0) - ms)).toBe(nearest);
      }),
    );
  });

  it("whatever is switched beside it, a language is heard whole and once", async () => {
    const change = fc.record({
      wait: fc.integer({ min: 0, max: 9_000 }),
      languages: stack(LANGUAGES),
      other: fc.constantFrom("1", "2"),
      late: fc.boolean(),
    });
    await fc.assert(
      fc.property(
        fc.constantFrom(1, 95, 112),
        fc.constantFrom("ar", "en"),
        seeds,
        fc.array(change, { minLength: 1, maxLength: 8 }),
        (surah, constant, seed, changes) => {
          const room = new Room(apiOf(seed));
          const items: Parameters<typeof setupOf>[1] = [[surah, 1, surah, ayahsOf(surah)]];
          const setupWith = (languages: string[], other: string): Setup => {
            const all = languages.includes(constant) ? languages : [...languages, constant];
            all.sort((a, b) => Number(b === "ar") - Number(a === "ar"));
            const reciters = Object.fromEntries(
              all.map((language) => [
                language,
                `${language}-${language === constant ? "1" : other}`,
              ]),
            );
            return { ...setupOf(all, items), reciters: { [surah]: reciters } };
          };
          room.start(setupWith([constant], "1"));
          for (const { wait, languages, other, late } of changes) {
            room.output.advance(wait);
            if (room.view.status === "finished") break;
            room.slow = late;
            room.send({ type: "setup", setup: setupWith(languages, other) });
            room.output.advance(late ? 700 : 0);
            room.slow = false;
            room.answer();
          }
          room.output.advance(FOREVER);
          expect(room.view.status).toBe("finished");
          const answer = apiOf(seed)({
            type: "ask",
            n: 0,
            surah,
            language: constant,
            reciter: `${constant}-1`,
          });
          const files = [answer.bismillah, ...answer.tracks].flatMap((track) =>
            track ? [track.url.split("?")[0]] : [],
          );
          expect(room.files.filter((file) => file.startsWith(constant))).toEqual(files);
          // No file of another language is heard whole a second time either.
          const others = room.files.filter((file) => !file.includes("["));
          expect(new Set(others).size).toBe(others.length);
        },
      ),
      { numRuns: 1_000 },
    );
  });
});

describe("whatever happens", () => {
  const answers = fc.constantFrom<NoAnswer | "ok" | "2" | "b" | "hole">(
    "ok",
    "ok",
    "ok",
    "ok",
    "network",
    "withdrawn",
    "blocked",
    "text",
    "2",
    "b",
    "hole",
  );
  const times = fc.option(fc.integer({ min: 1, max: 3 }), { nil: null });
  const n = fc.nat(60);
  const events: fc.Arbitrary<
    Event | { type: "advance"; ms: number } | { type: "break" } | { type: "mend" }
  > = fc.oneof(
    {
      weight: 6,
      arbitrary: fc.record({ type: fc.constant("advance" as const), ms: fc.nat(8_000) }),
    },
    fc.constantFrom<Event>(
      { type: "play" },
      { type: "play" },
      { type: "pause" },
      { type: "next" },
      { type: "previous" },
      { type: "retry" },
      { type: "skip" },
      { type: "anew" },
      { type: "online" },
      { type: "repeat", repeat: { mode: "off" } },
      { type: "repeat", repeat: { mode: "all" } },
      { type: "sleep", sleep: "surah" },
      { type: "sleep", sleep: { minutes: 5 } },
      { type: "sleep", sleep: null },
    ),
    fc.constantFrom({ type: "break" as const }, { type: "mend" as const }),
    fc.record({ type: fc.constant("setup" as const), setup: setups }),
    fc.record({ type: fc.constant("open" as const), setup: setups }),
    fc.record({
      type: fc.constantFrom("seek_surah" as const, "seek_file" as const),
      ms: fc.integer({ min: -10, max: 40_000 }),
    }),
    fc.record({ type: fc.constant("volume" as const), volume: fc.integer({ min: -5, max: 105 }) }),
    ayahIn.chain(([surah, ayah]) =>
      fc.nat(2).map((at) => ({ type: "go" as const, item: at, surah, ayah })),
    ),
    times.map((count) => ({
      type: "repeat" as const,
      repeat: { mode: "passage" as const, times: count },
    })),
    fc.tuple(fc.integer({ min: 1, max: 8 }), fc.nat(4), times).map(([from, more, count]) => ({
      type: "repeat" as const,
      repeat: { mode: "range" as const, from, to: from + more, times: count },
    })),
    fc.record({
      type: fc.constantFrom("ended" as const, "failed" as const, "interrupted" as const),
      n,
    }),
    fc.record({ type: fc.constant("time" as const), n, offset_ms: fc.nat(9_000) }),
    fc.record({
      type: fc.constant("no_answer" as const),
      n,
      why: fc.constantFrom<NoAnswer>("network", "blocked"),
    }),
  );

  /** Numbers that something still waits for. The Room answers those itself. */
  const isAwaited = (room: Room, number: number): boolean => {
    const { doing, here, ahead } = room.state;
    if ("n" in doing && doing.n === number) return true;
    return [here, ahead].some((surah) =>
      Object.values(surah?.slots ?? {}).some((slot) => slot.state === "asked" && slot.n === number),
    );
  };

  it("the state stays valid, old answers change nothing, and it plays to the end", async () => {
    await fc.assert(
      fc.property(
        setups,
        seeds,
        fc.array(answers, { minLength: 1, maxLength: 12 }),
        fc.array(events, { maxLength: 60 }),
        (setup, seed, kinds, row) => {
          const good = apiOf(seed);
          let asked = 0;
          const room = new Room((command) => {
            const kind = kinds[asked++ % kinds.length] ?? "ok";
            const answer = good(command);
            if (kind === "ok") return answer;
            if (kind === "hole") return { ...answer, tracks: answer.tracks.slice(1) };
            if (kind === "2")
              return {
                ...answer,
                text_version: answer.text_version && { ...answer.text_version, id: "2" },
              };
            if (kind === "b")
              return { ...answer, tracks: answer.tracks.map((t) => ({ ...t, url: `${t.url}b` })) };
            return kind;
          });
          room.start(setup);
          for (const event of row) {
            if (event.type === "advance") room.output.advance(event.ms);
            else if (event.type === "break") room.output.offline = true;
            else if (event.type === "mend") room.output.offline = false;
            else if ("n" in event && !isAwaited(room, event.n)) {
              const result = step(room.state, event, room.output.now_ms);
              expect(result.state).toBe(room.state);
              expect(result.commands).toEqual([]);
            } else if (!("n" in event)) room.send(event);
          }

          // Everything works again: nobody is left standing.
          room.output.offline = false;
          room.api = good;
          room.send({ type: "repeat", repeat: { mode: "off" } });
          room.send({ type: "sleep", sleep: null });
          for (let turn = 0; turn < 50 && room.view.status !== "finished"; turn++) {
            room.send({ type: "play" });
            room.output.advance(FOREVER);
          }
          expect(room.view.status).toBe("finished");
        },
      ),
      { numRuns: 200 },
    );
  });
});
