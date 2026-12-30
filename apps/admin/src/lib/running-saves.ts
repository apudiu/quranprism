// What may have changed since a page read it: saves on their way, and answers
// from before a save.
import type { Query, QueryClient } from "@tanstack/solid-query";

interface Saves {
  /** By the id of the record; undefined for those that do not say what they change. */
  running: Map<string | undefined, Set<object>>;
  listeners: Set<() => void>;
}

const all = new WeakMap<QueryClient, Saves>();

function savesOf(cache: QueryClient): Saves {
  let saves = all.get(cache);
  if (!saves) all.set(cache, (saves = { running: new Map(), listeners: new Set() }));
  return saves;
}

/** Says that `save` changes this record. Call the answer when it is over. */
export function startSave(
  cache: QueryClient,
  record: string | undefined,
  save: object,
): () => void {
  const { running, listeners } = savesOf(cache);
  running.set(record, (running.get(record) ?? new Set()).add(save));
  for (const listener of listeners) listener();
  return () => {
    const saves = running.get(record);
    saves?.delete(save);
    if (saves?.size === 0) running.delete(record);
    for (const listener of listeners) listener();
  };
}

/** Whether a save of this record is on its way that is none of `mine`; undefined asks for those that do not say. */
export const isBeingSaved = (
  cache: QueryClient,
  record: string | undefined,
  mine: ReadonlySet<object>,
): boolean => [...(savesOf(cache).running.get(record) ?? [])].some((save) => !mine.has(save));

/** Calls when a save begins or is over, or a query changes. Answers with how to stop that. */
export function watch(cache: QueryClient, look: () => void): () => void {
  const { listeners } = savesOf(cache);
  const unsubscribe = cache.getQueryCache().subscribe(look);
  listeners.add(look);
  return () => {
    unsubscribe();
    listeners.delete(look);
  };
}

/** Every object in an answer with this id, and how deep: 1 for the answer itself, more in a list. */
function* placesOf(answer: unknown, record: string): Generator<[object: object, depth: number]> {
  let level = [answer];
  for (let depth = 1; depth <= 6 && level.length > 0; depth++) {
    const next: unknown[] = [];
    for (const value of level) {
      if (typeof value !== "object" || value === null) continue;
      if ((value as { id?: unknown }).id === record) yield [value, depth];
      next.push(...(Object.values(value) as unknown[]));
    }
    level = next;
  }
}

function depthOf(answer: unknown, record: string): number {
  for (const [, depth] of placesOf(answer, record)) return depth;
  return Infinity;
}

/**
 * Whether an answer holds the record, and this may be it. An object that a page
 * made itself, such as `{ id }` from the address, has the id and not the rest.
 *
 * Only the names are compared. The values of a record that is just being read
 * again are not on the page yet, and that is no mistake of anybody.
 */
export function isLoaded(cache: QueryClient, id: string, record: object): "yes" | "no" | "other" {
  let found: "no" | "other" = "no";
  for (const query of cache.getQueryCache().getAll()) {
    for (const [answer] of placesOf(query.state.data, id)) {
      if (isPartOf(answer, record)) return "yes";
      found = "other";
    }
  }
  return found;
}

const isPartOf = (answer: object, record: object): boolean =>
  Object.keys(answer).every((name) => name in record);

/**
 * The query that `given`, what the page holds, came from. That is told by the names
 * in it, and by when it was changed where two have the same. Ask when it is opened: later
 * the page may be a moment behind the cache.
 */
export function originOf(cache: QueryClient, record: string, given: object): Query | undefined {
  const changedAt = (value: object): unknown => (value as { updated_at?: unknown }).updated_at;
  let from: Query | undefined;
  let distance = Infinity;
  for (const query of cache.getQueryCache().getAll()) {
    if (!query.isActive()) continue;
    for (const [answer, depth] of placesOf(query.state.data, record)) {
      if (!isPartOf(answer, given)) continue;
      const far = changedAt(answer) === changedAt(given) ? depth : depth + 100;
      if (far < distance) [distance, from] = [far, query];
    }
  }
  return from;
}

/**
 * The queries that gave a record to the page: the nearest, and `origin`. A list
 * that only shows it too is none of them: a long list is slow to read again. Nor is
 * one that is not on screen, which nobody would read again.
 */
export function sourcesOf(cache: QueryClient, record: string, origin?: Query): Query[] {
  let nearest = Infinity;
  let sources: Query[] = [];
  for (const query of cache.getQueryCache().getAll()) {
    if (!query.isActive()) continue;
    const depth = depthOf(query.state.data, record);
    if (depth < nearest) [nearest, sources] = [depth, []];
    if (depth === nearest && depth < Infinity) sources.push(query);
  }
  const isMissing =
    origin?.isActive() &&
    !sources.includes(origin) &&
    depthOf(origin.state.data, record) < Infinity;
  return isMissing ? [...sources, origin!] : sources;
}

export const isReading = (query: Query): boolean => query.state.fetchStatus !== "idle";

/**
 * After a save every answer may be old, whatever its screen says that it
 * changes. Those on screen are read again now, the others when they are opened.
 *
 * Cancels first: a request that began before the save may answer without it, and
 * with nothing shown yet invalidating alone would settle for that one.
 */
export async function markAllOld(cache: QueryClient): Promise<void> {
  await cache.cancelQueries();
  void cache.invalidateQueries();
}

/** When the queries on screen with these keys were read again, or could not be. */
export async function readingOf(
  cache: QueryClient,
  keys: readonly (readonly unknown[])[],
): Promise<void> {
  const named = keys
    .flatMap((queryKey) => cache.getQueryCache().findAll({ queryKey, type: "active" }))
    // Many pages, one after the other: nobody waits for those.
    .filter(
      (query) => !Array.isArray((query.state.data as { pages?: unknown } | undefined)?.pages),
    );
  if (!named.some(isReading)) return;
  await new Promise<void>((done) => {
    const stop = cache.getQueryCache().subscribe(() => {
      if (named.some(isReading)) return;
      stop();
      done();
    });
  });
}
