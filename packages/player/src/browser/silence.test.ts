import { expect, it } from "vitest";
import { silenceOf } from "./silence";

it.each([1, 500, 700, 10_000, 60_000])("a silence of %i ms is as long, and silent", async (ms) => {
  const file = silenceOf(ms);
  expect(file.type).toBe("audio/wav");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const word = (at: number): string => String.fromCharCode(...bytes.slice(at, at + 4));
  expect([word(0), word(8), word(12), word(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
  expect(view.getUint32(4, true)).toBe(bytes.length - 8);
  const samples = view.getUint32(40, true);
  expect(samples).toBe(bytes.length - 44);
  expect((samples / view.getUint32(24, true)) * 1_000).toBe(ms);
  // 8 bits have no sign: the middle is 128, and anything else would be a click.
  expect(bytes.slice(44).every((sample) => sample === 128)).toBe(true);
});
