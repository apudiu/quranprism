import { describe, expect, it } from "vitest";

import { BLOCK, toBlocks, type Block } from "./blocks";

type Item = { id: string };
const items = (...ids: (string | number)[]): Item[] => ids.map((id) => ({ id: String(id) }));
const count = (n: number, from = 0): Item[] =>
  items(...Array.from({ length: n }, (_, i) => i + from));
const key = (row: Item): string => row.id;
const flat = (blocks: Block<Item>[]): Item[] => blocks.flatMap((block) => block.rows);
const homes = (blocks: Block<Item>[]): Map<string, number> =>
  new Map(blocks.flatMap((block) => block.keys.map((k) => [k, block.id] as const)));

describe("rows in blocks", () => {
  it("holds all rows in their order, ten in a block", () => {
    const blocks = toBlocks(count(25), key);
    expect(flat(blocks)).toEqual(count(25));
    expect(blocks.map((block) => block.keys.length)).toEqual([BLOCK, BLOCK, 5]);
  });

  it("fills the last block first when more rows come, and leaves the others as they are", () => {
    const rows = count(25);
    const before = toBlocks(rows, key);
    const after = toBlocks([...rows, ...count(25, 25)], key, before);
    expect(after.map((block) => block.keys.length)).toEqual([10, 10, 10, 10, 10]);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[2]!.id).toBe(before[2]!.id);
  });

  it.each([
    ["at the top", 0],
    ["in the middle", 13],
    ["between two blocks", 10],
    ["at the end", 30],
  ])("a new row %s moves no other to another block", (_, at) => {
    const rows = count(30);
    const before = toBlocks(rows, key);
    const next = rows.toSpliced(at, 0, ...items("new"));
    const after = toBlocks(next, key, before);
    expect(flat(after)).toEqual(next);
    const now = homes(after);
    for (const [k, id] of homes(before)) expect(now.get(k)).toBe(id);
  });

  it("a row that goes leaves the others where they are", () => {
    const rows = count(30);
    const before = toBlocks(rows, key);
    const next = rows.filter((row) => !["0", "14", "20", "21"].includes(row.id));
    const after = toBlocks(next, key, before);
    expect(flat(after)).toEqual(next);
    const now = homes(before);
    for (const [k, id] of homes(after)) expect(now.get(k)).toBe(id);
  });

  it("stays right in any order, and shows a record that comes twice once", () => {
    let before: Block<Item>[] = [];
    // Always the same numbers, so that a failure can be repeated.
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 300; round++) {
      const rows = items(...Array.from({ length: next(60) }, () => next(80)));
      const once = [...new Set(rows.map(key))];
      before = toBlocks(rows, key, before);
      expect(flat(before).map(key)).toEqual(once);
      expect(before.flatMap((block) => block.keys)).toEqual(once);
      expect(new Set(before.map((block) => block.id)).size).toBe(before.length);
      expect(before.every((block) => block.keys.length > 0)).toBe(true);
    }
  });

  it("passes on what changed in a record", () => {
    const rows = count(20);
    const before = toBlocks(rows, key);
    const changed = { id: "3" };
    const after = toBlocks(rows.with(3, changed), key, before);
    expect(after[0]!.rows[3]).toBe(changed);
    expect(after[1]).toBe(before[1]);
  });
});
