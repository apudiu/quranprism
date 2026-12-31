import { describe, expect, it } from "vitest";
import type { SurahAnswer } from "./contracts";
import { faultIn } from "./check";
import type { AskCommand } from "./state";
import { fakeAnswer } from "./testing";
import { Room, answerOf, setupOf } from "./testing-room";

/** What the review of the player found at the edges: joined Ayahs, and no language left. */

const HOUR = 3_600_000;
const joining = (joined: { from: number; to: number }[], language: string) => (c: AskCommand) =>
  fakeAnswer({
    surah: c.surah,
    language: c.language,
    slug: c.reciter,
    joined: c.language === language ? joined : [],
  });
const listen = (room: Room, ms = HOUR): string[] => {
  room.output.advance(ms);
  return room.files.map((file) => file.replace(/^(\w+)-1\/\d+\//, "$1 "));
};

describe("Ayahs that were not heard are not taken for heard", () => {
  const api = joining([{ from: 1, to: 4 }], "en");
  const arabic = setupOf(["ar"], [[112, 4, 112, 4]]);
  const both = setupOf(["ar", "en"], [[112, 4, 112, 4]]);
  // The Surah is heard from its first Ayah then, so it has its head (S59).
  const all = ["ar 0-0", "en 0-0", "ar 1-1", "ar 2-2", "ar 3-3", "ar 4-4", "en 1-4"];

  it("a joining translation that is switched on before the start", () => {
    const opened = new Room(api).start(both);
    expect(listen(opened)).toEqual(all);
    const room = new Room(api);
    room.send({ type: "open", setup: arabic });
    room.send({ type: "setup", setup: both });
    room.send({ type: "play" });
    expect(listen(room)).toEqual(all);
  });

  it("one that is switched on while the Ayah is read after a jump (S65)", () => {
    const room = new Room(api).start(arabic);
    room.output.advance(300);
    room.send({ type: "setup", setup: both });
    expect(listen(room)).toEqual(["ar 4-4[0-300]", ...all]);
  });

  it("goes on where it is if what comes before was heard just now (S65)", () => {
    const from = (languages: string[]) => setupOf(languages, [[112, 2, 112, 4]]);
    const room = new Room(joining([{ from: 2, to: 4 }], "en")).start(from(["ar"]));
    room.output.advance(1_002 + 700 + 300);
    room.send({ type: "setup", setup: from(["ar", "en"]) });
    expect(listen(room)).toEqual(["ar 2-2", "ar 3-3", "ar 4-4", "en 2-4"]);
  });

  it("another Reciter who joins what comes before", () => {
    const setup = setupOf(["ar", "en"], [[2, 1, 2, 286]]);
    const other = { ...setup, reciters: { "2": { ar: "ar-1", en: "en-2" } } };
    const room = new Room((c) =>
      c.reciter === "en-2" ? joining([{ from: 98, to: 100 }], "en")(c) : answerOf(c),
    ).start(setup);
    room.send({ type: "go", item: 0, surah: 2, ayah: 100 });
    room.output.advance(1_100 + 500 + 300);
    room.send({ type: "setup", setup: other });
    expect(room.view.passage).toEqual({ from: 98, to: 100 });
    room.output.heard.length = 0;
    expect(listen(room, 10_000).slice(0, 4)).toEqual([
      "ar 98-98",
      "ar 99-99",
      "ar 100-100",
      "en-2/2/98-100",
    ]);
  });

  it("a language that had nothing left when the passage became larger again", () => {
    const joined: Record<string, { from: number; to: number }[]> = {
      "bn-1": [{ from: 1, to: 4 }],
      "bn-2": [{ from: 1, to: 3 }],
      "fa-1": [{ from: 1, to: 2 }],
    };
    const with_ = (languages: string[], bangla = "bn-1") => ({
      ...setupOf(languages, [[112, 1, 112, 4]]),
      reciters: { "112": { en: "en-1", fa: "fa-1", bn: bangla } },
    });
    const room = new Room((c) =>
      fakeAnswer({
        surah: 112,
        language: c.language,
        slug: c.reciter,
        joined: joined[c.reciter] ?? [],
      }),
    ).start(with_(["en"]));
    while (room.files.at(-1) !== "en-1/112/2-2") room.output.advance(100);
    room.send({ type: "setup", setup: with_(["bn", "en"]) });
    expect(room.view.passage).toEqual({ from: 1, to: 4 });
    // Only 1 and 2 again, of which English was heard.
    room.send({ type: "setup", setup: with_(["en", "fa"]) });
    room.output.advance(300);
    room.send({ type: "setup", setup: with_(["bn", "en", "fa"], "bn-2") });
    expect(room.view.passage).toEqual({ from: 1, to: 3 });
    // Bangla was switched on after its turn (S61), also if something else is changed then.
    room.send({
      type: "setup",
      setup: { ...with_(["bn", "en", "fa"], "bn-2"), pause_passage_ms: 0 },
    });
    expect(listen(room)).toEqual([
      ...["en 0-0", "en 1-1", "en 2-2", "fa 1-2", "en 3-3", "fa 3-3"],
      ...["bn-2/112/4-4", "en 4-4", "fa 4-4"],
    ]);
  });

  it("does not bring back what the listener skipped", () => {
    const setup = setupOf(["ar", "en"], [[112, 2, 112, 2]]);
    const room = new Room();
    room.output.broken.add("ar-1/112/2-2?1a");
    room.start(setup);
    room.output.advance(HOUR);
    room.send({ type: "skip" });
    room.output.advance(700);
    room.send({ type: "setup", setup: { ...setup, pause_passage_ms: 0 } });
    expect(listen(room)).toEqual(["en 2-2"]);
    expect(room.view.status).toBe("finished");
  });
});

describe("a Bismillah that only joined Ayahs brought in", () => {
  const api = joining([{ from: 1, to: 3 }], "en");
  const change = (items: Parameters<typeof setupOf>[1]) => {
    const setup = setupOf(["ar", "en"], items);
    const room = new Room(api).start(setup);
    for (let volume_pct = 90; volume_pct > 50; volume_pct -= 10) {
      room.output.advance(200);
      room.send({
        type: "setup",
        setup: { ...setup, layers: setup.layers.map((layer) => ({ ...layer, volume_pct })) },
      });
    }
    return listen(room);
  };
  const once = ["ar 0-0", "en 0-0", "ar 1-1", "ar 2-2", "ar 3-3", "en 1-3"];

  it("goes on when the mix is changed, and stays in its item", () => {
    expect(change([[108, 3, 108, 3]])).toEqual(once);
    expect(
      change([
        [108, 3, 108, 3],
        [108, 1, 108, 2],
      ]),
    ).toEqual([...once, ...once]);
  });
});

describe("no language left for a moment", () => {
  const setup = setupOf(["ar", "en"], [[2, 1, 2, 286]]);
  const without = { ...setup, layers: setup.layers.slice(1) };
  const at200 = (room: Room) => {
    room.send({ type: "go", item: 0, surah: 2, ayah: 200 });
    room.output.advance(300);
    return room;
  };

  it("keeps the place when the last one is switched off and on", () => {
    const room = at200(
      new Room((c) => (c.language === "en" ? "withdrawn" : answerOf(c))).start(setup),
    );
    room.send({ type: "setup", setup: without });
    expect(room.view.trouble?.kind).toBe("nothing_to_play");
    room.send({ type: "pause" });
    expect(room.written.at(-1)?.position).toMatchObject({
      ayah: 200,
      language: "ar",
      offset_ms: 300,
    });
    room.send({ type: "setup", setup });
    expect(room.view).toMatchObject({ passage: { from: 200 }, file_ms: { at: 300 } });
  });

  const lose = (again: (c: AskCommand) => SurahAnswer | "withdrawn") => {
    const only = setupOf(["en"], [[2, 1, 2, 286]]);
    const room = at200(new Room().start(only));
    room.output.broken.add("en-1/2/200-200?1a");
    room.api = again;
    room.output.advance(HOUR);
    expect(room.view.trouble?.kind).toBe("nothing_to_play");
    return room;
  };

  it("keeps the place after a 404", () => {
    const room = lose(() => "withdrawn");
    room.output.broken.clear();
    room.api = answerOf;
    room.send({ type: "play" });
    expect(room.view).toMatchObject({ passage: { from: 200 }, trouble: null });
  });

  it("begins the Surah at its start only after another version of the text (CMP-3)", () => {
    const second = (c: AskCommand) =>
      fakeAnswer({ surah: c.surah, language: "en", slug: c.reciter, version: "2" });
    const room = lose(second);
    room.send({ type: "play" });
    expect(room.view.passage).toEqual({ from: 0, to: 0 });
  });
});

it("plays nothing by the short bar after the end", () => {
  const setup = setupOf(["ar", "en"], [[112, 2, 112, 3]]);
  const room = new Room(joining([{ from: 2, to: 3 }], "ar")).start(setup);
  while (!room.output.sounding?.startsWith("en-1/112/3")) room.output.advance(50);
  room.send({ type: "setup", setup: { ...setup, layers: setup.layers.slice(0, 1) } });
  room.output.advance(HOUR);
  const { length } = room.output.commands;
  room.send({ type: "seek_file", ms: 10 });
  expect(room.output.commands).toHaveLength(length);
  expect(room.view).toMatchObject({ status: "finished", reading: null, file_ms: null });
});

it("begins again after the end, by play and by a jump", () => {
  const setup = setupOf(["ar", "en"], [[112, 2, 112, 3]]);
  const all = ["ar 2-2", "en 2-2", "ar 3-3", "en 3-3"];
  const room = new Room().start(setup);
  expect(listen(room)).toEqual(all);
  room.send({ type: "play" });
  expect(listen(room)).toEqual([...all, ...all]);
  room.send({ type: "go", item: 0, surah: 112, ayah: 3 });
  room.send({ type: "play" });
  expect(listen(room)).toEqual([...all, ...all, ...all.slice(2)]);
});

it("hears all of a repeated passage again, also if something is changed then", () => {
  const setup = setupOf(["ar", "en"], [[112, 2, 112, 2]]);
  const room = new Room().start(setup);
  room.send({ type: "repeat", repeat: { mode: "passage", times: 2 } });
  while (room.files.length < 2) room.output.advance(100);
  while (!room.output.sounding?.startsWith("ar-1")) room.output.advance(100);
  room.send({ type: "setup", setup: { ...setup, pause_passage_ms: 0 } });
  expect(listen(room)).toEqual(["ar 2-2", "en 2-2", "ar 2-2", "en 2-2"]);
});

it("hears again what somebody goes back to, also if something is changed then", () => {
  const setup = setupOf(["ar", "en"], [[112, 2, 112, 3]]);
  const room = new Room().start(setup);
  while (room.files.length < 2) room.output.advance(100);
  room.send({ type: "seek_surah", ms: 0 });
  room.output.advance(300);
  room.send({ type: "setup", setup: { ...setup, pause_passage_ms: 0 } });
  expect(listen(room).slice(-4)).toEqual(["ar 2-2", "en 2-2", "ar 3-3", "en 3-3"]);
});

it("finds an Ayah in the item that has it when no joined Ayahs bring it in any more", () => {
  const items: Parameters<typeof setupOf>[1] = [
    [108, 3, 108, 3],
    [108, 1, 108, 2],
  ];
  const room = new Room();
  const position = {
    ...{ item_index: 0, surah: 108, ayah: 2, language: "ar", reciter: "ar-1", offset_ms: 300 },
    updated_at: new Date(0).toISOString(),
  };
  room.send({ type: "open", setup: setupOf(["ar"], items), position });
  room.send({ type: "play" });
  expect(listen(room)).toEqual(["ar 2-2[300-1002]"]);
});

it("stays in its item when somebody seeks while an answer is missing", () => {
  const items: Parameters<typeof setupOf>[1] = [
    [108, 3, 108, 3],
    [108, 1, 108, 2],
  ];
  const room = new Room(joining([{ from: 1, to: 3 }], "en")).start(setupOf(["ar", "en"], items));
  room.slow = true;
  room.send({ type: "setup", setup: setupOf(["ar", "fa"], items) });
  room.send({ type: "seek_surah", ms: 0 });
  room.slow = false;
  room.answer();
  expect(room.view).toMatchObject({ passage: { from: 3, to: 3 } });
  expect(listen(room).slice(0, 3)).toEqual(["ar 3-3", "fa 3-3", "ar 0-0"]);
});

describe("a range", () => {
  const range = { type: "repeat", repeat: { mode: "range", from: 1, to: 2, times: 2 } } as const;

  it("begins with its first Ayah, also while an answer is missing", () => {
    const room = new Room().start(setupOf(["ar"], [[112, 1, 112, 4]]));
    room.send({ type: "go", item: 0, surah: 112, ayah: 4 });
    room.slow = true;
    room.send({ type: "setup", setup: setupOf(["ar", "en"], [[112, 1, 112, 4]]) });
    room.send(range);
    room.slow = false;
    room.answer();
    expect(room.view).toMatchObject({ passage: { from: 1 }, repeat: { mode: "range", left: 2 } });
  });

  it("is played if it is chosen after the end", () => {
    for (const from of [1, 3]) {
      const room = new Room().start(setupOf(["ar"], [[112, 1, 112, 4]]));
      room.output.advance(HOUR);
      room.output.heard.length = 0;
      room.send({ type: "repeat", repeat: { mode: "range", from, to: from + 1, times: 2 } });
      room.send({ type: "play" });
      const two = [`ar ${from}-${from}`, `ar ${from + 1}-${from + 1}`];
      expect(listen(room).slice(0, 4)).toEqual([...two, ...two]);
    }
  });
});

it("counts a repeated passage anew in what is opened next", () => {
  const room = new Room().start(setupOf(["ar"], [[112, 2, 112, 4]]));
  room.send({ type: "repeat", repeat: { mode: "passage", times: 3 } });
  room.output.advance(4_000);
  expect(room.view.repeat).toMatchObject({ left: 1 });
  room.send({ type: "open", setup: setupOf(["ar"], [[113, 2, 113, 4]]) });
  expect(room.view.repeat).toMatchObject({ times: 3, left: 3 });
});

describe("a language that was left out for want of a network", () => {
  const start = (items: Parameters<typeof setupOf>[1]) => {
    const room = new Room((c) => (c.language === "en" ? "network" : answerOf(c)));
    room.start(setupOf(["ar", "en"], items));
    room.send({ type: "skip" });
    expect(room.view.missing).toMatchObject([{ language: "en", why: "skipped" }]);
    return room;
  };

  it("comes back with the next passage", () => {
    const room = start([[112, 2, 112, 4]]);
    room.output.advance(200);
    room.api = answerOf;
    expect(listen(room)).toEqual(["ar 2-2", "ar 3-3", "en 3-3", "ar 4-4", "en 4-4"]);
    expect(room.view.missing).toEqual([]);
  });

  it("comes back as soon as the browser is online, in its turn", () => {
    const room = start([[112, 2, 112, 2]]);
    room.output.advance(200);
    room.api = answerOf;
    room.send({ type: "online" });
    expect(listen(room)).toEqual(["ar 2-2", "en 2-2"]);
  });

  it("holds nobody up while it is asked for, and stays left out without an answer", () => {
    const room = start([[112, 2, 112, 4]]);
    room.slow = true;
    expect(listen(room)).toEqual(["ar 2-2", "ar 3-3", "ar 4-4"]);
    const asked = room.asked.length;
    // One question at a time, however many passages go by.
    expect(room.open).toHaveLength(1);
    room.api = () => "network";
    room.answer();
    expect(room.asked).toHaveLength(asked);
    expect(room.view.missing).toMatchObject([{ why: "skipped" }]);
  });

  it("is asked for again in the next item of the same Surah", () => {
    const room = start([
      [112, 2, 112, 2],
      [112, 4, 112, 4],
    ]);
    room.output.advance(200);
    room.api = answerOf;
    expect(listen(room)).toEqual(["ar 2-2", "ar 4-4", "en 4-4"]);
  });
});

describe("what comes from outside", () => {
  it("is kept within its limits: the volume", () => {
    const gain = (volume: number, later?: number) => {
      const room = new Room(answerOf, { volume });
      room.start(setupOf(["ar"], [[112, 2, 112, 4]]));
      if (later !== undefined) room.send({ type: "volume", volume: later });
      room.output.advance(100);
      return [room.view.volume, room.output.heard.at(-1)];
    };
    expect(gain(150)).toMatchObject([100, { gain: 1 }]);
    expect(gain(Number.NaN)).toMatchObject([100, { gain: 1 }]);
    expect(gain(-5)).toMatchObject([0, { gain: 0 }]);
    expect(gain(50, 150)).toMatchObject([100, { gain: 1 }]);
    expect(gain(50, -1)).toMatchObject([0, { gain: 0 }]);
    expect(gain(50, Number.NaN)).toMatchObject([50, { gain: 0.5 }]);
  });

  it("is refused: tracks that are none, an Ayah that there is not", () => {
    const asked = { surah: 112, language: "en", slug: "en-1" };
    const good = fakeAnswer(asked);
    for (const tracks of [[null], [undefined], [1], null])
      expect(faultIn({ ...good, tracks } as never, asked)).toBe("unsound");
    const text = { runs: null, notes: [] };
    const tracks = good.tracks.map((track) => ({ ...track, text }));
    expect(faultIn({ ...good, tracks } as never, asked)).toBe("text");

    const room = new Room().start(setupOf(["ar"], [[112, 1, 112, 3]]));
    for (const ayah of [Number.NaN, 0, 4, 999, 1.5]) {
      room.send({ type: "go", item: 0, surah: 112, ayah });
      expect(room.view.passage?.from).toBe(0);
    }
  });

  it("is refused: a position that is none", () => {
    const room = new Room();
    const position = { item_index: -1, surah: 400 } as never;
    room.send({ type: "open", setup: setupOf(["ar"], [[112, 1, 112, 3]]), position });
    expect(room.view).toMatchObject({ surah: 112, passage: { from: 0 } });
  });
});

it("keeps the long bar within its length while an answer is missing", () => {
  const setup = setupOf(["ar", "en"], [[112, 4, 112, 4]], { pause_language_ms: 0 });
  const room = new Room().start(setup);
  room.output.advance(1_004 + 900);
  room.slow = true;
  const three = setupOf(["ar", "en", "fr"], [[112, 4, 112, 4]], { pause_language_ms: 10_000 });
  room.send({ type: "setup", setup: three });
  const bar = room.view.surah_ms;
  expect(bar).toEqual({ at: 1_904, length: 2_008 });
  room.answer();
  expect(room.view.surah_ms).toEqual({ at: 11_904, length: 23_012 });
});

describe("the next file is foretold (P2 plays without a gap by it)", () => {
  const missed = (room: Room) =>
    room.output.foretold.filter(({ was_prepared }) => !was_prepared).map(({ url }) => url);

  it("for each file but the first: languages, joined Ayahs, the Bismillah, Surahs, items", () => {
    const room = new Room(joining([{ from: 2, to: 3 }], "en"));
    room.start(
      setupOf(
        ["ar", "en"],
        [
          [112, 1, 113, 2],
          [1, 1, 1, 2],
        ],
      ),
    );
    room.output.advance(HOUR);
    expect(room.output.foretold.length).toBeGreaterThan(20);
    expect(missed(room)).toEqual(["ar-1/112/0-0?1a"]);
  });

  it("when something repeats", () => {
    const room = new Room().start(setupOf(["ar", "en"], [[112, 2, 112, 4]]));
    room.send({ type: "repeat", repeat: { mode: "passage", times: 2 } });
    room.output.advance(5_000);
    room.send({ type: "repeat", repeat: { mode: "range", from: 3, to: 4, times: 2 } });
    room.output.advance(10_000);
    room.send({ type: "repeat", repeat: { mode: "all" } });
    room.output.advance(30_000);
    expect(missed(room)).toEqual(["ar-1/112/2-2?1a"]);
  });

  it("anew when the languages change, and not while an answer is missing", () => {
    const setup = setupOf(["ar", "en"], [[112, 2, 112, 4]]);
    const room = new Room().start(setup);
    expect(room.output.prepared).toBe("en-1/112/2-2?1a");
    room.send({ type: "setup", setup: { ...setup, layers: setup.layers.slice(0, 1) } });
    expect(room.output.prepared).toBe("ar-1/112/3-3?1a");
    const { length } = room.output.commands;
    room.slow = true;
    room.send({ type: "setup", setup: setupOf(["ar", "fr"], [[112, 2, 112, 4]]) });
    expect(room.output.commands).toHaveLength(length);
    room.answer();
    expect(room.output.prepared).toBe("fr-1/112/2-2?1a");
  });
});

it("goes on if a silence cannot be played", () => {
  const room = new Room().start(setupOf(["ar", "en"], [[112, 2, 112, 2]]));
  room.output.advance(1_100);
  const n = room.output.busy_with ?? 0;
  expect(room.output.sounding).toBeNull();
  room.send({ type: "failed", n });
  expect(room.output.sounding).toBe("en-1/112/2-2?1a");
});

it("takes files that are cut in another way for another text", () => {
  let questions = 0;
  const room = new Room((c) =>
    c.language === "en" && questions++ > 0
      ? { ...joining([{ from: 3, to: 4 }], "en")(c) }
      : answerOf(c),
  );
  room.output.broken.add("en-1/112/2-2?1a");
  room.start(setupOf(["ar", "en"], [[112, 2, 112, 4]]));
  expect(listen(room)).toEqual(["ar 2-2", "ar 3-3", "ar 4-4"]);
  expect(room.view.missing).toMatchObject([{ why: "other_version" }]);
});

it("counts all of the passage for `previous`, not only the file that plays", () => {
  const room = new Room().start(setupOf(["ar", "en", "fr", "fa"], [[2, 10, 2, 20]]));
  room.send({ type: "next" });
  while (!room.output.sounding?.startsWith("fa-1/2/11")) room.output.advance(50);
  room.send({ type: "previous" });
  expect(room.view.passage?.from).toBe(11);
});

it("stops with the passage in which the time runs out, to the second, and begins without a pause", () => {
  const listenFor = (duration_ms: number) => {
    const room = new Room((c) =>
      fakeAnswer({
        surah: c.surah,
        language: c.language,
        slug: c.reciter,
        duration_ms: () => duration_ms,
      }),
    ).start(setupOf(["ar"], [[112, 2, 112, 4]]));
    room.send({ type: "sleep", sleep: { minutes: 5 } });
    room.output.advance(HOUR);
    return room;
  };
  expect(listenFor(300_000).view.passage?.from).toBe(3);
  expect(listenFor(299_999).view.passage?.from).toBe(4);
  const room = listenFor(300_000);
  const { length } = room.output.heard;
  room.send({ type: "play" });
  room.output.advance(100);
  expect(room.output.heard.slice(length)).toMatchObject([{ from_ms: 0, to_ms: 100 }]);
});
