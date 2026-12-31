import { describe, expect, it } from "vitest";
import type { Position } from "./contracts";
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
  offset_ms: 400,
  updated_at: "2026-12-31T00:00:00.000Z",
  ...more,
});
const opened = (position: Position, reciter: string | null = "en-1", with_ = setup) => {
  const room = new Room();
  room.send({ type: "open", setup: with_, position, reciter });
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
    // Who does not play writes nothing (`PB-16`).
    room.send({ type: "next" });
    room.output.advance(60_000);
    expect(room.written).toHaveLength(times.length + 1);
  });

  it("leads back to the same place (PB-11)", () => {
    const room = new Room().start(setup);
    room.send({ type: "go", item: 1, surah: 113, ayah: 3 });
    room.output.advance(1_003 + 500 + 400);
    room.send({ type: "pause" });
    const written = room.written.at(-1);
    expect(written).toMatchObject({
      position: { item_index: 1, surah: 113, ayah: 3, language: "en", offset_ms: 400 },
      reciter: "en-1",
    });
    const view = opened(written!.position, written!.reciter);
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
    expect(opened(place(), "en-2")).toMatchObject(start);
    expect(opened(place(), null)).toMatchObject(start);
    expect(opened(place({ language: "fr" }), "fr-1")).toMatchObject(start);
    expect(opened(place({ offset_ms: 999_999 }))).toMatchObject(start);
  });

  it("counts what stands before it as heard", () => {
    const room = new Room();
    room.send({ type: "open", setup, position: place(), reciter: "en-1" });
    room.send({ type: "play" });
    const { "113": cells } = setup.reciters;
    const reciters = { ...setup.reciters, "113": { ...cells, en: "en-2" } };
    room.send({ type: "setup", setup: { ...setup, reciters } });
    room.output.advance(1_503);
    expect(room.files).toEqual(["en-2/113/3-3"]);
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
    expect(opened(position, "ar-1").passage).toEqual({ from: 0, to: 0 });
  });

  it("is the beginning again after the end", () => {
    const room = new Room().start(setup);
    room.output.advance(3_600_000);
    expect(room.written.at(-1)?.position).toMatchObject({ item_index: 0, surah: 1, ayah: 1 });
    room.send({ type: "play" });
    expect(room.view).toMatchObject({ surah: 1, passage: { from: 1 }, playing: true });
  });
});
