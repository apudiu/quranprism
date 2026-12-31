import { describe, expect, it } from "vitest";
import type { Position } from "./contracts";
import type { AskCommand } from "./state";
import { fakeAnswer } from "./testing";
import { Room, setupOf } from "./testing-room";

const setup = setupOf(
  ["ar", "en"],
  [
    [1, 1, 1, 7],
    [112, 1, 113, 5],
  ],
);
const place = (more: Partial<Position> = {}): Position => ({
  item_index: 1,
  surah: 113,
  ayah: 3,
  language: "en",
  reciter: "en-1",
  offset_ms: 400,
  passage_from: 3,
  passage_to: 3,
  updated_at: "2026-12-31T00:00:00.000Z",
  ...more,
});
const opened = (position: Position, with_ = setup) => {
  const room = new Room();
  room.send({ type: "open", setup: with_, position });
  return room.view;
};

describe("the position", () => {
  it("is written every five seconds while playing, and at once on pause (PB-13)", () => {
    const room = new Room().start(setup);
    room.output.advance(23_000);
    const times = room.written.map(({ at_ms }) => at_ms);
    expect(times.length).toBeGreaterThanOrEqual(4);
    times
      .slice(1)
      .forEach((time, at) => expect(time - (times[at] ?? 0)).toBeGreaterThanOrEqual(5_000));
    room.output.advance(300);
    room.send({ type: "pause" });
    expect(room.written).toHaveLength(times.length + 1);
    // Who does not play writes nothing by the clock (`PB-16`), but a jump at once.
    room.output.advance(60_000);
    expect(room.written).toHaveLength(times.length + 1);
    room.send({ type: "go", item: 1, surah: 113, ayah: 4 });
    room.output.advance(60_000);
    expect(room.written).toHaveLength(times.length + 2);
    expect(room.written.at(-1)?.position).toMatchObject({ surah: 113, ayah: 4, offset_ms: 0 });
  });

  it("leads back to the same place (PB-11)", () => {
    const room = new Room().start(setup);
    room.send({ type: "go", item: 1, surah: 113, ayah: 3 });
    room.output.advance(1_003 + 500 + 400);
    room.send({ type: "pause" });
    const written = room.written.at(-1);
    expect(written).toMatchObject({
      position: {
        item_index: 1,
        surah: 113,
        ayah: 3,
        language: "en",
        reciter: "en-1",
        offset_ms: 400,
      },
    });
    const view = opened(written!.position);
    expect(view).toMatchObject({
      status: "paused",
      item: 1,
      surah: 113,
      passage: { from: 3, to: 3 },
      reading: { reciter: { slug: "en-1" } },
      file_ms: { at: 400 },
    });
  });

  it("starts the passage if the language or the Reciter changed (PB-12)", () => {
    const start = {
      passage: { from: 3 },
      reading: { reciter: { language: "ar" } },
      file_ms: { at: 0 },
    };
    expect(opened(place({ reciter: "en-2" }))).toMatchObject(start);
    expect(opened(place({ reciter: null }))).toMatchObject(start);
    expect(opened(place({ language: "fr", reciter: "fr-1" }))).toMatchObject(start);
    expect(opened(place({ offset_ms: 999_999 }))).toMatchObject(start);
  });

  it("counts what stands before it as heard", () => {
    const room = new Room();
    room.send({ type: "open", setup, position: place() });
    room.send({ type: "play" });
    const { "113": cells } = setup.reciters;
    const reciters = { ...setup.reciters, "113": { ...cells, en: "en-2" } };
    room.send({ type: "setup", setup: { ...setup, reciters } });
    room.output.advance(1_503);
    expect(room.files).toEqual(["en-2/113/3-3"]);
  });

  it("goes on inside a file of the first language too", () => {
    const view = opened(place({ language: "ar", reciter: "ar-1", offset_ms: 700 }));
    expect(view).toMatchObject({ reading: { reciter: { language: "ar" } }, file_ms: { at: 700 } });
  });

  it("leads back to an Ayah that only joined Ayahs brought in", () => {
    const api = (command: AskCommand) =>
      fakeAnswer({
        surah: command.surah,
        language: command.language,
        slug: command.reciter,
        joined: command.surah === 2 && command.language === "en" ? [{ from: 26, to: 27 }] : [],
      });
    const two = setupOf(
      ["ar", "en"],
      [
        [1, 1, 1, 7],
        [2, 27, 2, 30],
      ],
    );
    const room = new Room(api);
    room.send({ type: "open", setup: two });
    room.send({ type: "go", item: 1, surah: 2, ayah: 27 });
    room.send({ type: "play" });
    room.output.advance(300);
    room.send({ type: "pause" });
    const { position } = room.written.at(-1)!;
    expect(position).toMatchObject({ item_index: 1, surah: 2, ayah: 26, offset_ms: 300 });
    const later = new Room(api);
    later.send({ type: "open", setup: two, position });
    expect(later.view).toMatchObject({
      item: 1,
      surah: 2,
      passage: { from: 26, to: 27 },
      file_ms: { at: 300 },
    });
    // Nothing joins them any more: the nearest Ayah of the item.
    const alone = new Room(api);
    alone.send({ type: "open", setup: { ...two, layers: two.layers.slice(0, 1) }, position });
    expect(alone.view).toMatchObject({ item: 1, surah: 2, passage: { from: 27, to: 27 } });
  });

  it("names the Reciter whose file it is, also while another one is awaited", () => {
    const room = new Room().start(setup);
    room.output.advance(1_001 + 500 + 300);
    room.slow = true;
    const reciters = { ...setup.reciters, "1": { ar: "ar-1", en: "en-2" } };
    room.send({ type: "setup", setup: { ...setup, reciters } });
    room.send({ type: "pause" });
    expect(room.written.at(-1)?.position).toMatchObject({ reciter: "en-1", offset_ms: 300 });
  });

  it("finds its Ayah in another item, or begins at the start", () => {
    expect(opened(place({ item_index: 7 }))).toMatchObject({
      item: 1,
      surah: 113,
      file_ms: { at: 400 },
    });
    expect(opened(place({ surah: 2, ayah: 255 }))).toMatchObject({
      item: 0,
      surah: 1,
      passage: { from: 1 },
    });
  });

  it("is the head of the Surah while the Bismillah is read", () => {
    const room = new Room().start(setupOf(["ar", "en"], [[112, 1, 112, 4]]));
    room.output.advance(1_600);
    expect(room.view.reading?.reciter.language).toBe("en");
    room.send({ type: "pause" });
    const { position } = room.written.at(-1)!;
    expect(position).toMatchObject({ ayah: 1, language: "ar", offset_ms: 0 });
    expect(opened(position).passage).toEqual({ from: 0, to: 0 });
  });

  it("is the beginning again after the end", () => {
    const room = new Room().start(setup);
    room.output.advance(3_600_000);
    expect(room.written.at(-1)?.position).toMatchObject({ item_index: 0, surah: 1, ayah: 1 });
    room.send({ type: "play" });
    expect(room.view).toMatchObject({ surah: 1, passage: { from: 1 }, playing: true });
  });
});
