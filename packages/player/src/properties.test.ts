import * as fc from "fast-check";
import { describe, expect, inject, it } from "vitest";
import { ayahsOf, hasBismillah } from "./check";
import type { Item, Setup } from "./contracts";
import { step } from "./machine";
import { positionOf } from "./position";
import type { AskCommand, Event, NoAnswer } from "./state";
import { fakeAnswer } from "./testing";
import { Model } from "./testing-model";
import { Owed } from "./testing-owed";
import { Room, setupOf } from "./testing-room";

const FOREVER = 100 * 3_600_000;
/** `bun run test:long` multiplies the number of cases. */
const TIMES = inject("times");
declare module "vitest" {
  interface ProvidedContext {
    times: number;
  }
}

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
        // Only the very first file comes without a word before it.
        expect(room.output.foretold.slice(1).every((file) => file.was_prepared)).toBe(true);
      }),
      { numRuns: 500 * TIMES },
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
          let isLarger = false;
          for (const { wait, languages, other, late } of changes) {
            room.output.advance(wait);
            if (room.view.status === "finished") break;
            room.slow = late;
            const before = room.view.passage;
            room.send({ type: "setup", setup: setupWith(languages, other) });
            room.output.advance(late ? 700 : 0);
            room.slow = false;
            room.answer();
            const after = room.view.passage;
            if (before && after && after.from < before.from) isLarger = true;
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
          const heard = room.files.filter((file) => file.startsWith(constant));
          expect(heard).toEqual(expect.arrayContaining(files));
          // S65: only where joined Ayahs from before came in may a passage start anew.
          if (isLarger) return;
          expect(heard).toEqual(files);
          // No file of another language is heard whole a second time either.
          const others = room.files.filter((file) => !file.includes("["));
          expect(new Set(others).size).toBe(others.length);
        },
      ),
      { numRuns: 500 * TIMES },
    );
  });
});

describe("against the model that follows the PRD by hand", () => {
  const voice = fc.tuple(fc.constantFrom(...LANGUAGES), fc.constantFrom("1", "2"));
  const voices = fc
    .uniqueArray(voice, { minLength: 1, maxLength: 4, selector: ([language]) => language })
    .map((some) =>
      [...some]
        .sort(([a], [b]) => Number(b === "ar") - Number(a === "ar"))
        .map(([language, reciter]) => `${language}-${reciter}`),
    );
  const spot = fc.record({ item: fc.nat(2), ayah: fc.nat(20) });
  const act = fc.oneof(
    { weight: 5, arbitrary: voices.map((stack) => ({ do: "change" as const, stack })) },
    // Everything is off for a moment: null is what was on before.
    {
      weight: 2,
      arbitrary: fc.option(voices, { freq: 3 }).map((stack) => ({ do: "blink" as const, stack })),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        do: fc.constant("repeat" as const),
        range: fc.option(fc.tuple(fc.nat(20), fc.nat(2)), { freq: 3 }),
        times: fc.integer({ min: 1, max: 3 }),
      }),
    },
    { weight: 1, arbitrary: fc.record({ do: fc.constant("mix" as const) }) },
    { weight: 2, arbitrary: spot.map((to) => ({ do: "go" as const, ...to })) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant("next" as const) }) },
    // Null: with the languages of before.
    {
      weight: 2,
      arbitrary: fc.option(voices, { freq: 2 }).map((stack) => ({ do: "reopen" as const, stack })),
    },
    {
      weight: 2,
      // Null: the first of those that are chosen, often the only one.
      arbitrary: fc
        .option(voice, { freq: 1 })
        .map((some) => ({ do: "withdraw" as const, voice: some?.join("-") ?? null })),
    },
  );
  const moment = fc.record({
    files: fc.constantFrom(0, 0, 1, 1, 2, 3, 5),
    isInside: fc.boolean(),
    isPaused: fc.boolean(),
    act,
  });
  const scripts = fc.constantFrom(1, 95, 108, 112, 113).chain((surah) => {
    const ayah = fc.integer({ min: 1, max: ayahsOf(surah) });
    return fc.record({
      surah: fc.constant(surah),
      seed: seeds,
      items: fc.array(
        fc.tuple(ayah, ayah).map(([a, b]) => ({ from: Math.min(a, b), to: Math.max(a, b) })),
        { minLength: 1, maxLength: 3 },
      ),
      stack: voices,
      pause_ms: fc.constantFrom(0, 400),
      beforePlay: fc.array(act, { maxLength: 2 }),
      moments: fc.array(moment, { maxLength: 7 }),
    });
  });

  it("hears the same files and leaves nothing out, whatever is done", async () => {
    await fc.assert(
      fc.property(scripts, ({ surah, seed, items, stack, pause_ms, beforePlay, moments }) => {
        const api = apiOf(seed);
        const answer = (name: string) =>
          api({ type: "ask", n: 0, surah, language: name.split("-")[0] ?? "", reciter: name });
        const withdrawn = new Set<string>(["de-1"]);
        let now = stack;
        let volume_pct = 100;
        const setup = (): Setup => ({
          items: items.map(({ from, to }) => ({
            surah_from: surah,
            ayah_from: from,
            surah_to: surah,
            ayah_to: to,
          })),
          layers: now.map((name) => ({ language: name.split("-")[0] ?? "", volume_pct })),
          reciters: { [surah]: Object.fromEntries(now.map((name) => [name.split("-")[0], name])) },
          pause_language_ms: pause_ms,
          pause_passage_ms: pause_ms,
        });
        const newRoom = (): Room => {
          const next = new Room((c) => (withdrawn.has(c.reciter) ? "withdrawn" : api(c)));
          for (const name of withdrawn) breakAll(next, name);
          return next;
        };
        const breakAll = (where: Room, name: string): void => {
          const { bismillah, tracks } = answer(name);
          for (const track of [bismillah, ...tracks]) if (track) where.output.broken.add(track.url);
        };
        let room = newRoom();
        let model = new Model(items, now, answer, withdrawn);
        const compare = (): void =>
          expect(room.files.map((file) => file.replace(`/${surah}/`, " "))).toEqual(model.heard);
        const canBeHeard = (): string[] => now.filter((name) => !withdrawn.has(name));
        const every = [
          stack,
          ...[...beforePlay, ...moments.map(({ act: what }) => what)].map((what) =>
            "stack" in what ? (what.stack ?? []) : [],
          ),
        ].flat();
        const files = every.flatMap((name) =>
          answer(name).tracks.map(({ ayah_from, ayah_to }) => ({ from: ayah_from, to: ayah_to })),
        );
        const owed = new Owed(items, files, canBeHeard());
        let noted = 0;
        /** What sounded since the last time. */
        const note = (): void => {
          const { heard } = room.output;
          // The last piece may still grow.
          const open = owed.pieces.at(-1);
          const same = heard[noted - 1];
          if (open && same && "url" in same) open.to_ms = same.to_ms;
          for (; noted < heard.length; noted++) {
            const piece = heard[noted];
            if (!piece || !("url" in piece)) continue;
            const [voiceName = "", , place = ""] = (piece.url.split("?")[0] ?? "").split("/");
            const [from = 0, to = 0] = place.split("-").map(Number);
            const { from_ms, to_ms } = piece;
            owed.pieces.push({
              ...{ item: room.items[noted] ?? room.view.item, voice: voiceName, from, to },
              ...{ from_ms, to_ms, length_ms: (to - from + 1) * 1_000 + from },
            });
          }
        };

        /** How far the file is that is being read, or was before a pause. */
        const reading = (): number | null => {
          const { file } = room.output;
          return file && (file.plays || file.at_ms > 0) ? file.at_ms : null;
        };
        /** Whoever waits for a player that does nothing any more waits forever. */
        const mayWait = (turn: number): void => {
          if (turn > 1_000) throw new Error("the player stands still");
        };
        const listen = (): void => {
          const { ended } = room.output;
          let turn = 0;
          while (
            room.output.ended === ended &&
            room.view.status !== "stuck" &&
            room.view.status !== "finished"
          ) {
            mayWait(turn++);
            room.output.advance(room.output.left_ms);
          }
          model.listen();
        };
        const doIt = (what: typeof act extends fc.Arbitrary<infer T> ? T : never): void => {
          const at_ms = reading();
          note();
          switch (what.do) {
            case "change":
              now = what.stack;
              room.send({ type: "setup", setup: setup() });
              owed.switchTo(canBeHeard());
              return model.change(now, at_ms);
            case "blink": {
              const after = what.stack ?? now;
              for (const next of [["de-1"], after]) {
                now = next;
                room.send({ type: "setup", setup: setup() });
                if (next === after) owed.switchTo(canBeHeard());
                model.change(now, next === after ? null : at_ms);
              }
              return;
            }
            case "repeat": {
              const { item: at, passage } = room.view;
              const own = items[at] ?? { from: 1, to: 1 };
              const { times } = what;
              const from = own.from + ((what.range?.[0] ?? 0) % (own.to - own.from + 1));
              const range = what.range && { from, to: from + what.range[1] };
              room.send({
                type: "repeat",
                repeat: range ? { mode: "range", ...range, times } : { mode: "passage", times },
              });
              const isTaken = model.repeat({ range, times }, at_ms);
              if (!isTaken) return;
              owed.forgetRounds();
              if (!range) return;
              const isElsewhere = !passage || passage.to < from || passage.from > range.to;
              if (isElsewhere && room.view.passage?.from !== passage?.from)
                expect(owed.move(at, from)).toEqual([]);
              const { passage: shown, reading: file } = room.view;
              owed.repeat(range, times, at, file?.track.ayah_from ?? shown?.from ?? from);
              return;
            }
            case "mix":
              volume_pct = volume_pct === 100 ? 60 : 100;
              room.send({ type: "setup", setup: setup() });
              return model.change(now, at_ms);
            case "go": {
              const item = what.item % items.length;
              const { from, to } = items[item] ?? { from: 1, to: 1 };
              const ayah = from + (what.ayah % (to - from + 1));
              room.send({ type: "go", item, surah, ayah });
              expect(owed.move(item, ayah)).toEqual([]);
              return model.go(item, ayah, at_ms);
            }
            case "next": {
              if (model.isLost) return;
              const { item: at, passage } = room.view;
              room.send({ type: "next" });
              const { view } = room;
              if (view.item !== at || view.passage?.from !== passage?.from)
                expect(
                  owed.move(
                    view.item,
                    Math.max(view.passage?.from ?? 1, items[view.item]?.from ?? 1),
                  ),
                ).toEqual([]);
              return model.next(at_ms);
            }
            case "reopen": {
              const isPlaying = room.state.playing;
              const position = positionOf(room.state, 0);
              const place = model.leave(at_ms);
              compare();
              if (what.stack) {
                // Who was there stays in the same order: a position does not tell another one.
                const placeOf = (name: string) =>
                  now.findIndex((old) => old.split("-")[0] === name.split("-")[0]);
                const stay = what.stack
                  .filter((name) => placeOf(name) >= 0)
                  .sort((a, b) => placeOf(a) - placeOf(b));
                now = what.stack.map((name) =>
                  placeOf(name) >= 0 ? (stay.shift() ?? name) : name,
                );
              }
              room = newRoom();
              noted = 0;
              owed.forgetRounds();
              if (what.stack) owed.switchTo(canBeHeard());
              room.send({ type: "open", setup: setup(), position });
              model = new Model(items, now, answer, withdrawn, place);
              if (isPlaying) room.send({ type: "play" });
              return;
            }
            case "withdraw": {
              const name = what.voice ?? now[0] ?? "";
              withdrawn.add(name);
              owed.switchTo(canBeHeard());
              breakAll(room, name);
              model.withdraw(name, at_ms);
              // Its file fails, is tried again and asked for before it is given up.
              if (room.output.file?.url.startsWith(`${name}/`) && !room.state.playing)
                room.send({ type: "play" });
              return;
            }
          }
        };
        /** A file that does not come is noticed at once if it is its turn. */
        const settle = (): void => {
          let turn = 0;
          while (room.state.playing && room.output.broken.has(room.view.reading?.track.url ?? "")) {
            do {
              mayWait(turn++);
              room.output.advance(room.output.left_ms || 1);
            } while (room.view.trouble && !room.view.trouble.stuck);
            model.notice();
          }
        };

        room.send({ type: "open", setup: setup() });
        for (const what of beforePlay) if (what.do !== "withdraw") doIt(what);
        room.send({ type: "play" });
        model.tryAgain();
        for (const { files, isInside, isPaused, act: what } of moments) {
          for (let turn = 0; turn < files && !model.isLost; turn++) listen();
          if (model.isOver) break;
          if (isInside && model.file && !withdrawn.has(model.file.voice)) {
            if (!room.output.file) room.output.advance(room.output.left_ms);
            if (room.output.left_ms > 300) room.output.advance(300);
          }
          const isStill = isPaused && what.do !== "withdraw";
          if (isStill) room.send({ type: "pause" });
          doIt(what);
          settle();
          if (model.isOver) break;
          if (isStill) {
            room.send({ type: "play" });
            model.tryAgain();
            settle();
          }
        }
        for (let turn = 0; !model.isOver && !model.isLost; turn++) {
          mayWait(turn);
          listen();
        }
        while (room.output.busy_with !== null) room.output.advance(room.output.left_ms);
        note();
        expect(owed.missing(room.view.status === "finished")).toEqual([]);
        compare();
        expect(room.view.status).toBe(model.isOver ? "finished" : "stuck");
      }),
      { numRuns: Math.max(5_000, 2_000 * TIMES) },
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
  type Around = { type: "break" } | { type: "mend" } | { type: "call" } | { type: "stand still" };
  const events: fc.Arbitrary<Event | { type: "advance"; ms: number } | Around> = fc.oneof(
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
    fc.constantFrom(
      { type: "break" as const },
      { type: "mend" as const },
      { type: "call" as const },
      { type: "stand still" as const },
    ),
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
      type: fc.constantFrom<"ended" | "failed" | "waiting" | "interrupted">(
        ...(["ended", "failed", "waiting", "interrupted"] as const),
      ),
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
            else if (event.type === "stand still") room.output.wait();
            else if (event.type === "call") {
              room.output.interrupt();
              expect(room.view.playing).toBe(false);
            } else if ("n" in event && event.n !== null && !isAwaited(room, event.n)) {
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
      { numRuns: 200 * TIMES },
    );
  });
});
