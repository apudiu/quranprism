import { describe, expect, it } from "vitest";
import type { AskCommand } from "./state";
import { fakeAnswer } from "./testing";
import { Room, answerOf, setupOf } from "./testing-room";

const HOUR = 3_600_000;
const joining = (from: number, to: number, language: string) => (command: AskCommand) =>
  fakeAnswer({
    surah: command.surah,
    language: command.language,
    slug: command.reciter,
    joined: command.language === language ? [{ from, to }] : [],
  });

describe("the order of what is heard", () => {
  it("plays each Ayah in every language, with pauses, and stops (PB-1, PB-22)", () => {
    const room = new Room().start(setupOf(["ar", "bn"], [[1, 1, 1, 2]]));
    room.output.advance(HOUR);
    expect(room.story).toEqual([
      "ar-1/1/1-1",
      "500",
      "bn-1/1/1-1",
      "700",
      "ar-1/1/2-2",
      "500",
      "bn-1/1/2-2",
    ]);
    expect(room.view).toMatchObject({ status: "finished", playing: false });
    // Nobody has to stay awake for more.
    expect(room.output.commands.at(-1)).toEqual({ type: "pause" });
  });

  it("plays joined Ayahs in Arabic first, then the translation once (PB-20)", () => {
    const room = new Room(joining(26, 27, "en")).start(setupOf(["ar", "en"], [[2, 26, 2, 26]]));
    expect(room.view.extended).toEqual({
      asked: { from: 26, to: 26 },
      heard: { from: 26, to: 27 },
    });
    room.output.advance(HOUR);
    expect(room.story).toEqual(["ar-1/2/26-26", "ar-1/2/27-27", "500", "en-1/2/26-27"]);
  });

  it("reads the Bismillah once in each language (PB-21)", () => {
    const from = (surah: number, ayah: number) => {
      const room = new Room().start(setupOf(["ar", "en"], [[surah, ayah, surah, ayah]]));
      room.output.advance(HOUR);
      return room.files;
    };
    expect(from(2, 1)).toEqual(["ar-1/2/0-0", "en-1/2/0-0", "ar-1/2/1-1", "en-1/2/1-1"]);
    expect(from(9, 1)).toEqual(["ar-1/9/1-1", "en-1/9/1-1"]);
    expect(from(2, 255)).toEqual(["ar-1/2/255-255", "en-1/2/255-255"]);
  });

  it("goes on over Surahs and items, and asks for one Surah ahead only", () => {
    const setup = setupOf(
      ["ar"],
      [
        [113, 5, 114, 1],
        [112, 1, 112, 1],
        [108, 3, 108, 3],
      ],
    );
    const room = new Room().start(setup);
    expect(room.asked.map(({ surah }) => surah)).toEqual([113, 114]);
    room.output.advance(HOUR);
    expect(room.files).toEqual([
      "ar-1/113/5-5",
      "ar-1/114/0-0",
      "ar-1/114/1-1",
      "ar-1/112/0-0",
      "ar-1/112/1-1",
      "ar-1/108/3-3",
    ]);
    expect(room.asked.map(({ surah }) => surah)).toEqual([113, 114, 112, 108]);
    expect(room.story.filter((piece) => piece === "700")).toHaveLength(5);
  });

  it("asks for the next Surah two minutes before it is needed, not at once", () => {
    const room = new Room().start(setupOf(["ar"], [[2, 200, 3, 1]]));
    expect(room.asked).toHaveLength(1);
    room.output.advance(86 * 60_000);
    expect(room.asked.map(({ surah }) => surah)).toEqual([2, 3]);
  });

  it("plays a passage twice if two items meet in it, and says so at each (S45)", () => {
    const room = new Room(joining(2, 3, "en")).start(
      setupOf(
        ["ar", "en"],
        [
          [112, 1, 112, 2],
          [112, 3, 112, 4],
        ],
        { pause_language_ms: 0 },
      ),
    );
    expect(room.view.extended).toMatchObject({ heard: { to: 3 } });
    room.output.advance(HOUR);
    expect(room.files.filter((file) => file === "en-1/112/2-3")).toHaveLength(2);
    expect(room.view.extended).toMatchObject({ asked: { from: 3 }, heard: { from: 2, to: 4 } });
    // It does not leave the Surah, so it keeps the answer.
    expect(room.asked).toHaveLength(2);
  });

  it("waits for a slow answer and doubles no pause", () => {
    const room = new Room();
    room.slow = true;
    room.start(setupOf(["ar"], [[112, 4, 113, 1]]));
    room.answer();
    room.output.advance(HOUR);
    expect(room.view.status).toBe("loading");
    expect(room.files).toEqual(["ar-1/112/4-4"]);
    room.answer();
    room.output.advance(HOUR);
    expect(room.story).toEqual(["ar-1/112/4-4", "700", "ar-1/113/0-0", "700", "ar-1/113/1-1"]);
  });
});

describe("moving", () => {
  it("lands on the start of a passage in the first language (PB-5)", () => {
    const room = new Room(joining(2, 3, "en")).start(setupOf(["ar", "en"], [[112, 1, 112, 4]]));
    room.output.advance(1_700);
    // The passage of 2 and 3 begins at 2500 + 700 + 2502 + 700.
    for (const ms of [6_402, 5_200, 8_900]) {
      room.send({ type: "seek_surah", ms });
      expect(room.view).toMatchObject({
        passage: { from: 2, to: 3 },
        reading: { reciter: { language: "ar" }, track: { ayah_from: 2 } },
        surah_ms: { at: 6_402 },
        file_ms: { at: 0 },
        playing: true,
      });
    }
  });

  it("scrubs inside a file and leaves what follows as it is", () => {
    const room = new Room().start(setupOf(["ar", "en"], [[1, 1, 1, 1]]));
    room.output.advance(100);
    room.send({ type: "seek_file", ms: 900 });
    room.output.advance(HOUR);
    expect(room.story).toEqual(["ar-1/1/1-1[0-100]", "ar-1/1/1-1[900-1001]", "500", "en-1/1/1-1"]);
  });

  it("goes to the next and the previous passage, also over Surahs", () => {
    const room = new Room().start(setupOf(["ar"], [[111, 4, 112, 1]]));
    const at = () => `${room.view.surah}:${room.view.passage?.from}`;
    const press = (type: "next" | "previous") => {
      room.send({ type });
      return at();
    };
    expect([press("next"), press("next"), press("next"), press("next")]).toEqual([
      "111:5",
      "112:0",
      "112:1",
      "112:1",
    ]);
    expect([press("previous"), press("previous"), press("previous"), press("previous")]).toEqual([
      "112:0",
      "111:5",
      "111:4",
      "111:4",
    ]);
  });

  it("starts the passage again if it has been read for a while", () => {
    const room = new Room().start(setupOf(["ar", "en"], [[2, 1, 2, 286]]));
    room.send({ type: "go", item: 0, surah: 2, ayah: 100 });
    room.output.advance(3_100);
    room.send({ type: "previous" });
    expect(room.view).toMatchObject({ passage: { from: 100 }, surah_ms: {}, file_ms: { at: 0 } });
    room.send({ type: "previous" });
    expect(room.view.passage?.from).toBe(99);
  });

  it("goes to an Ayah of an item", () => {
    const room = new Room().start(
      setupOf(
        ["ar"],
        [
          [1, 1, 1, 7],
          [112, 1, 114, 6],
        ],
      ),
    );
    room.send({ type: "go", item: 1, surah: 113, ayah: 3 });
    expect(room.view).toMatchObject({ item: 1, surah: 113, passage: { from: 3 }, playing: true });
    room.send({ type: "go", item: 1, surah: 113, ayah: 1 });
    expect(room.view.passage).toEqual({ from: 0, to: 0 });
    room.send({ type: "go", item: 0, surah: 113, ayah: 1 });
    expect(room.view.item).toBe(1);
  });

  it("stays silent when it is moved while paused, and plays from there", () => {
    const room = new Room().start(setupOf(["ar"], [[1, 1, 1, 7]]));
    room.send({ type: "pause" });
    room.send({ type: "next" });
    room.output.advance(HOUR);
    expect(room.story).toEqual([]);
    room.send({ type: "play" });
    room.output.advance(1_002);
    expect(room.story).toEqual(["ar-1/1/2-2"]);
  });
});

describe("repeating and sleeping", () => {
  const heard = (repeat: Parameters<Room["send"]>[0], ms = HOUR) => {
    const room = new Room().start(setupOf(["ar", "en"], [[112, 1, 112, 4]]));
    room.send({ type: "go", item: 0, surah: 112, ayah: 2 });
    room.send(repeat);
    room.output.advance(ms);
    return { room, ayahs: room.files.map((file) => file.split("/")[2]) };
  };

  it("repeats a passage in all languages, then goes on (PB-8)", () => {
    const { room, ayahs } = heard({ type: "repeat", repeat: { mode: "passage", times: 3 } });
    expect(ayahs).toEqual(["2-2", "2-2", "2-2", "2-2", "2-2", "2-2", "3-3", "3-3", "4-4", "4-4"]);
    expect(room.view.repeat.mode).toBe("off");
    expect(room.story.filter((piece) => piece === "700")).toHaveLength(4);
  });

  it("repeats until it is turned off", () => {
    const { room } = heard({ type: "repeat", repeat: { mode: "passage", times: null } });
    expect(room.view).toMatchObject({ playing: true, passage: { from: 2, to: 2 } });
    room.send({ type: "repeat", repeat: { mode: "off" } });
    room.output.advance(HOUR);
    expect(room.view.status).toBe("finished");
  });

  it("repeats a range (PB-29), and is done with it when somebody leaves it", () => {
    const range = { mode: "range", from: 2, to: 3, times: 2 } as const;
    const { ayahs } = heard({ type: "repeat", repeat: range });
    expect(ayahs.filter((_, at) => at % 2 === 0)).toEqual(["2-2", "3-3", "2-2", "3-3", "4-4"]);
    const { room } = heard({ type: "repeat", repeat: { ...range, from: 3 } }, 100);
    expect(room.view.passage).toEqual({ from: 3, to: 3 });
    room.send({ type: "next" });
    expect(room.view.repeat.mode).toBe("off");
    const two = new Room().start(setupOf(["ar"], [[112, 1, 113, 5]]));
    two.send({ type: "repeat", repeat: range });
    two.send({ type: "go", item: 0, surah: 113, ayah: 2 });
    expect(two.view.repeat.mode).toBe("off");
  });

  it("counts anew after a jump", () => {
    const { room } = heard({ type: "repeat", repeat: { mode: "passage", times: 2 } }, 5_000);
    expect(room.view).toMatchObject({ passage: { from: 2 }, repeat: { left: 1 } });
    room.send({ type: "next" });
    expect(room.view.repeat).toMatchObject({ left: 2 });
  });

  it("does not repeat the Bismillah with the first Ayah (PB-21)", () => {
    const room = new Room().start(setupOf(["ar"], [[112, 1, 112, 1]]));
    room.send({ type: "repeat", repeat: { mode: "passage", times: 2 } });
    room.output.advance(HOUR);
    expect(room.files).toEqual(["ar-1/112/0-0", "ar-1/112/1-1", "ar-1/112/1-1"]);
  });

  it("starts from the first item again (PB-9)", () => {
    const room = new Room().start(
      setupOf(
        ["ar"],
        [
          [112, 4, 112, 4],
          [113, 5, 113, 5],
        ],
      ),
    );
    room.send({ type: "repeat", repeat: { mode: "all" } });
    room.output.advance(5 * (1_000 + 700) + 10);
    expect(room.files.slice(0, 3)).toEqual(["ar-1/112/4-4", "ar-1/113/5-5", "ar-1/112/4-4"]);
  });

  it("refuses a count that there is not", () => {
    for (const times of [0, 100, 1.5]) {
      const { room } = heard({ type: "repeat", repeat: { mode: "passage", times } }, 0);
      expect(room.view.repeat.mode).toBe("off");
    }
  });

  it("finishes the passage in all languages when the time is up (PB-30, CMP-17)", () => {
    const api = (command: AskCommand) =>
      fakeAnswer({
        surah: command.surah,
        language: command.language,
        slug: command.reciter,
        duration_ms: () => 200_000,
      });
    const room = new Room(api).start(setupOf(["ar", "en"], [[2, 5, 2, 9]]));
    room.send({ type: "sleep", sleep: { minutes: 5 } });
    room.output.advance(HOUR);
    expect(room.output.heard).toMatchObject([
      { url: "ar-1/2/5-5?1a", to_ms: 200_000 },
      { silence_ms: 500 },
      { url: "en-1/2/5-5?1a", to_ms: 200_000 },
    ]);
    // It waits at the next passage, and goes on from there.
    expect(room.view).toMatchObject({ playing: false, sleep: null, passage: { from: 6 } });
    expect(room.written.at(-1)?.position).toMatchObject({ ayah: 6, language: "ar", offset_ms: 0 });
    room.send({ type: "play" });
    room.output.advance(1_000);
    expect(room.output.heard.at(-1)).toMatchObject({ url: "ar-1/2/6-6?1a", from_ms: 0 });
  });

  it("stops at the end of the Surah", () => {
    const room = new Room().start(
      setupOf(
        ["ar"],
        [
          [112, 3, 112, 3],
          [112, 4, 114, 6],
        ],
      ),
    );
    room.send({ type: "sleep", sleep: "surah" });
    room.output.advance(HOUR);
    expect(room.files).toEqual(["ar-1/112/3-3", "ar-1/112/4-4"]);
    expect(room.view).toMatchObject({ playing: false, surah: 113 });
  });

  it("forgets a time that ran out while it was paused", () => {
    const room = new Room().start(setupOf(["ar"], [[112, 1, 112, 4]]));
    room.send({ type: "sleep", sleep: { minutes: 5 } });
    room.send({ type: "pause" });
    room.output.advance(HOUR);
    room.send({ type: "play" });
    room.output.advance(HOUR);
    expect(room.view.status).toBe("finished");
  });
});

describe("a setup that changes while it plays", () => {
  const three = setupOf(["ar", "en", "fr"], [[112, 2, 112, 3]]);
  const without = (...languages: string[]) => ({
    ...three,
    layers: three.layers.filter(({ language }) => !languages.includes(language)),
  });
  const withReciter = (language: string, slug: string) => ({
    ...three,
    reciters: { ...three.reciters, "112": { ...three.reciters["112"], [language]: slug } },
  });
  /** Changes the setup in the middle of the English of Ayah 2. */
  const during = (first: typeof three, then: typeof three, api = answerOf) => {
    const room = new Room(api).start(first);
    while (!room.output.sounding?.startsWith("en-1/112/2")) room.output.advance(50);
    room.output.advance(200);
    room.send({ type: "setup", setup: then });
    return room;
  };
  const names = (room: Room) => {
    room.output.advance(HOUR);
    return room.files.map((file) => file.replace("/112/", " "));
  };

  it("goes on when a language is switched off, and drops it", () => {
    expect(names(during(three, without("fr")))).toEqual([
      "ar-1 2-2",
      "en-1 2-2",
      "ar-1 3-3",
      "en-1 3-3",
    ]);
  });

  it("goes to the next language if the one that is read is switched off", () => {
    const files = names(during(three, without("en")));
    expect(files[1]).toMatch(/^en-1 2-2\[0-/);
    expect(files.toSpliced(1, 1)).toEqual(["ar-1 2-2", "fr-1 2-2", "ar-1 3-3", "fr-1 3-3"]);
  });

  it("begins a new language in its turn, or with the next passage", () => {
    expect(names(during(without("fr"), three))).toEqual([
      "ar-1 2-2",
      "en-1 2-2",
      "fr-1 2-2",
      "ar-1 3-3",
      "en-1 3-3",
      "fr-1 3-3",
    ]);
    expect(names(during(without("ar"), three))).toEqual([
      "en-1 2-2",
      "fr-1 2-2",
      "ar-1 3-3",
      "en-1 3-3",
      "fr-1 3-3",
    ]);
  });

  it("begins the file again with another Reciter for what is read", () => {
    const files = names(during(three, withReciter("en", "en-2")));
    expect(files[1]).toMatch(/^en-1 2-2\[0-/);
    expect(files.slice(2)).toEqual(["en-2 2-2", "fr-1 2-2", "ar-1 3-3", "en-2 3-3", "fr-1 3-3"]);
  });

  it("misses and doubles nothing when the order changes", () => {
    const turned = { ...three, layers: [0, 2, 1].map((at) => three.layers[at]!) };
    const files = names(during(three, turned));
    expect(files.slice(0, 3)).toEqual(["ar-1 2-2", "en-1 2-2", "fr-1 2-2"]);
    expect(files.slice(3)).toEqual(["ar-1 3-3", "fr-1 3-3", "en-1 3-3"]);
  });

  it("waits for a language whose answer is on the way before the passage ends", () => {
    const room = during(without("fr"), without("fr"));
    room.slow = true;
    room.send({ type: "setup", setup: three });
    room.output.advance(HOUR);
    expect(room.view.status).toBe("loading");
    room.slow = false;
    room.answer();
    expect(names(room).slice(0, 4)).toEqual(["ar-1 2-2", "en-1 2-2", "fr-1 2-2", "ar-1 3-3"]);
  });

  it("does not read again what was read when a joining translation goes", () => {
    const room = new Room(joining(2, 3, "fr")).start(three);
    while (!room.output.sounding?.startsWith("fr")) room.output.advance(50);
    room.send({ type: "setup", setup: without("fr") });
    expect(names(room).filter((file) => !file.startsWith("fr"))).toEqual([
      "ar-1 2-2",
      "ar-1 3-3",
      "en-1 2-2",
      "en-1 3-3",
    ]);
  });

  it("keeps the answer of a language that is switched off and on again (CMP-3)", () => {
    const room = during(three, without("fr"));
    room.send({ type: "setup", setup: three });
    expect(room.asked).toHaveLength(3);
  });

  it("reads everything again after a jump back, also what was off meanwhile", () => {
    const room = new Room().start(setupOf(["ar", "en"], [[112, 1, 112, 4]]));
    room.send({ type: "go", item: 0, surah: 112, ayah: 3 });
    room.output.advance(1_003 + 500 + 1_000);
    const only = setupOf(["ar"], [[112, 1, 112, 4]]);
    room.send({ type: "setup", setup: only });
    room.send({ type: "previous" });
    room.send({ type: "previous" });
    expect(room.view.passage?.from).toBe(2);
    room.output.heard.length = 0;
    room.output.advance(300);
    room.send({ type: "setup", setup: setupOf(["ar", "en"], [[112, 1, 112, 4]]) });
    expect(names(room).slice(0, 3)).toEqual(["ar-1 2-2", "en-1 2-2", "ar-1 3-3"]);
  });

  it("goes on in the pause, and waits if somebody jumps before the answer is here", () => {
    const room = during(without("fr"), without("fr"));
    room.slow = true;
    room.send({ type: "setup", setup: withReciter("ar", "ar-2") });
    room.send({ type: "next" });
    expect(room.view.status).toBe("loading");
    room.slow = false;
    room.answer();
    expect(names(room).slice(-3)).toEqual(["ar-2 3-3", "en-1 3-3", "fr-1 3-3"]);
  });

  it("does not go back to a Reciter who was replaced while the answer is on its way", () => {
    const room = during(three, three);
    room.slow = true;
    room.send({ type: "setup", setup: withReciter("en", "en-2") });
    room.send({ type: "seek_file", ms: 100 });
    expect(room.output.sounding).toBeNull();
  });

  it("hears nothing in the late answer of a language that is off again", () => {
    const room = during(without("fr"), without("fr"));
    room.slow = true;
    room.send({ type: "setup", setup: three });
    room.send({ type: "setup", setup: without("fr") });
    const { commands } = room.output;
    const before = commands.length;
    room.answer();
    expect(commands).toHaveLength(before);
    expect(names(room)).toEqual(["ar-1 2-2", "en-1 2-2", "ar-1 3-3", "en-1 3-3"]);
  });

  it("begins the item anew if the place is not in the setup any more", () => {
    const room = during(three, { ...three, items: setupOf([], [[113, 2, 113, 3]]).items });
    expect(room.view).toMatchObject({ surah: 113, passage: { from: 2 }, playing: true });
  });

  it("changes the volume of what is playing (PB-4, PB-17)", () => {
    const room = during(three, {
      ...three,
      layers: three.layers.map((layer) => ({ ...layer, volume_pct: 40 })),
    });
    expect(room.output.commands.at(-1)).toEqual({ type: "gain", gain: 0.4 });
    room.send({ type: "volume", volume: 50 });
    expect(room.output.commands.at(-1)).toEqual({ type: "gain", gain: 0.2 });
    room.output.advance(HOUR);
    expect(room.output.heard.at(-1)).toMatchObject({ gain: 0.2 });
  });

  it("refuses a setup that cannot be played, and what plays goes on", () => {
    const room = new Room().start(three);
    expect(() => room.send({ type: "setup", setup: { ...three, layers: [] } })).toThrow();
    room.output.advance(HOUR);
    expect(room.view.status).toBe("finished");
  });
});

it("says that the volume cannot be set, and sets none (PB-28 on an iPhone)", () => {
  const room = new Room(answerOf, { can_set_volume: false });
  room.start(setupOf(["ar"], [[112, 1, 112, 4]]));
  room.send({ type: "volume", volume: 10 });
  room.output.advance(HOUR);
  expect(room.view.can_set_volume).toBe(false);
  for (const command of room.output.commands) {
    expect(command.type).not.toBe("gain");
    if (command.type === "load") expect(command.gain).toBeNull();
  }
});
