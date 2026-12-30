/** Rows that the browser draws, or skips, together. */
export interface Block<T> {
  id: number;
  keys: string[];
  rows: T[];
}

/** So many rows are in a block; the height that kit.css tells of is for them. */
export const BLOCK = 10;

let lastId = 0;

/**
 * The rows in blocks. A row stays in the block where it was: in another it would
 * be built anew, and lose the focus or the menu that is open on it. So a block
 * grows when a row comes in between, and shrinks when one goes. A block without
 * a change is the same object.
 *
 * A key that comes twice is the same record, moved while the pages were read.
 */
export function toBlocks<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  before: readonly Block<T>[] = [],
): Block<T>[] {
  const items = new Map<string, T>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!items.has(key)) items.set(key, row);
  }
  const home = new Map<string, Block<T>>();
  for (const block of before) for (const key of block.keys) home.set(key, block);
  /** Where the last row of each block is now. */
  const end = new Map<Block<T>, number>();
  let index = 0;
  for (const key of items.keys()) {
    const block = home.get(key);
    if (block) end.set(block, index);
    index++;
  }

  const blocks: Block<T>[] = [];
  const used = new Set<Block<T>>();
  let at: Block<T> | undefined;
  /** The block that `at` continues. */
  let from: Block<T> | undefined;
  const begin = (old: Block<T> | undefined): Block<T> => {
    if (old) used.add(old);
    from = old;
    const block = { id: old?.id ?? ++lastId, keys: [], rows: [] };
    blocks.push(block);
    return block;
  };
  index = 0;
  for (const [key, row] of items) {
    const old = home.get(key);
    if (old && !used.has(old)) at = begin(old);
    else if (!at) at = begin(undefined);
    else if (old !== from || !old) {
      const isBetween = from !== undefined && (end.get(from) ?? -1) > index;
      if (at.keys.length >= BLOCK && !isBetween) at = begin(undefined);
    }
    at.keys.push(key);
    at.rows.push(row);
    index++;
  }
  const old = new Map(before.map((block) => [block.id, block]));
  return blocks.map((block) => {
    const same = old.get(block.id);
    return same &&
      same.rows.length === block.rows.length &&
      same.rows.every((row, i) => row === block.rows[i] && same.keys[i] === block.keys[i])
      ? same
      : block;
  });
}
