import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { openEars, type Ears } from "./ears";
import { KINDS, sitDown, type HeardFile, type Listener } from "./listener";
import { makeTones, type Tones } from "./tones";

let around: { ears: Ears; tones: Tones };
beforeAll(async () => {
  if (KINDS.length > 0) around = { ears: await openEars(), tones: await makeTones() };
}, 30_000);
afterAll(async () => {
  await around?.ears.close();
  await around?.tones.close();
});

const names = (heard: HeardFile[]): string[] => heard.map(({ name }) => name);

describe.each(KINDS)("%s", (kind) => {
  test("a whole Surah in three languages, without pauses", async () => {
    const me = await sitDown(kind, around);
    await me.open(["ar", "en", "fr"], [112, 1, 112, 4], [0, 0]);
    await me.press("play");
    await me.sees("finished", 40_000);
    const heard = await me.heard();
    console.log(heard);
    console.log(me.bench.lines.filter((l) => l.includes("gap")).join("\n"));
    console.log(me.complaints);
    expect(names(heard)).toHaveLength(15);
    await me.close();
  }, 60_000);
});
void (null as Listener | null);
