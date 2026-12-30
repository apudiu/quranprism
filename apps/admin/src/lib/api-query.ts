import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/solid-query";
import {
  createEffect,
  createMemo,
  createProjection,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";

import { NoAnswerError } from "~/lib/query";
import { useSession } from "~/lib/session";

interface CommonOptions {
  queryKey: readonly unknown[];
  enabled?: boolean;
  /**
   * While the first answer for a new queryKey is on its way, keep showing the
   * last one: a filtered table does not blink. `isPrevious` says it is old. For
   * lists only; on one record it throws in development.
   */
  keepPrevious?: boolean;
}

export interface ApiQueryOptions<T> extends CommonOptions {
  /** Pass the signal on to the client, so a page someone left stops asking. */
  queryFn: (context: { signal: AbortSignal }) => Promise<T>;
  /** Asks again every so many milliseconds while the tab is visible; nothing stops it. */
  pollEvery?: number | ((data: T | undefined) => number | undefined);
  /** Asked again at every return to the tab, and by each page that needs it. */
  isAlwaysOld?: boolean;
}

export interface ApiQuery<T> {
  /** The latest answer; undefined until there is one, and never throws. */
  readonly data: T | undefined;
  /** Whether data answers an earlier queryKey, shown until this one's arrives. */
  readonly isPrevious: boolean;
  /**
   * Whether the first answer is on its way. False when nothing is coming, because there is
   * no session; the frame explains that above the page.
   */
  readonly isPending: boolean;
  readonly error: Error | null;
  refetch(): void;
}

/** What useQuery and useInfiniteQuery have in common. */
interface Result<D> {
  readonly data: D | undefined;
  readonly isPending: boolean;
  readonly error: Error | null;
  refetch(): unknown;
}

/** After this long nobody is waiting any more. */
const LONGEST_READ = 30_000;

/**
 * Ends a read that gets no answer. Without an end a list says for ever that it is
 * loading, and a form that waits for its record can never be saved.
 */
function inTime<T>(
  left: AbortSignal,
  read: (context: { signal: AbortSignal }) => Promise<T>,
): Promise<T> {
  const end = new AbortController();
  const leave = (): void => end.abort(left.reason);
  if (left.aborted) leave();
  left.addEventListener("abort", leave);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => {
      fail(new NoAnswerError());
      end.abort();
    }, LONGEST_READ);
  });
  return Promise.race([(async () => read({ signal: end.signal }))(), tooLong]).finally(() => {
    clearTimeout(timer);
    left.removeEventListener("abort", leave);
  });
}

/**
 * Rows that cannot be told apart are matched by place: what someone typed in
 * one, or its error, moves to another when a row above it goes.
 */
function warnAboutRows(queryKey: readonly unknown[]): void {
  console.warn(
    `useApiQuery ${JSON.stringify(queryKey)}: each row of a list needs an "id" that no other ` +
      "row of it has. If the API gives none, add one in queryFn.",
  );
}

function listsIn(answer: unknown): unknown[][] {
  if (Array.isArray(answer)) return [answer];
  return Object.values(answer ?? {}).filter((value) => Array.isArray(value));
}

function hasUnclearRows(list: unknown[]): boolean {
  const rows = list.filter((row) => typeof row === "object" && row !== null);
  const ids = new Set(rows.map((row) => (row as { id?: unknown }).id));
  return ids.has(undefined) || ids.size < rows.length;
}

/**
 * Reads how long each list in an answer is, however deep it lies. A part of a page whose
 * code comes just as an answer changes (`lazy`) would otherwise be shown the old length of
 * a list that nobody had read before, and never the new one (solid-js 2.0.6).
 * `plain` is the same answer outside the projection: of that, only the way to a list is read.
 */
function watchLists(plain: unknown, shown: () => unknown): void {
  if (typeof plain !== "object" || plain === null) return;
  if (Array.isArray(plain)) void (shown() as unknown[] | undefined)?.length;
  for (const [key, value] of Object.entries(plain)) {
    watchLists(value, () => (shown() as Record<string, unknown> | undefined)?.[key]);
  }
}

/**
 * The part every read shares.
 *
 * solid-query v6 hands `data` to Solid's async graph, which is wrong for a page that is on
 * screen before its data. Read after a failure, it throws, and the page goes with it. Read while
 * a newer answer is on its way, it holds back what else changes with it, without a sign. So the
 * answer comes from the cache, once there is one. A projection keeps the rows of a list that are
 * still in the next answer, by their id.
 *
 * The projection gets a copy. It writes each next answer into the objects of the last one, and
 * given a cached object a second time it would show what it wrote into it: one record's values
 * as those of another.
 */
function answers<D, T>(
  query: Result<D>,
  queryKey: () => readonly unknown[],
  keepPrevious: () => boolean,
  read: (data: D) => T,
): ApiQuery<T> {
  const { state } = useSession();
  const coming = (): boolean => state() === "signed-in" || state() === "unknown";
  const cache = useQueryClient();

  // Not query.dataUpdatedAt: two answers can arrive within one millisecond.
  const [changes, setChanges] = createSignal(0, { ownedWrite: true });
  onCleanup(
    cache.getQueryCache().subscribe((event) => {
      if (event.type === "updated" || event.type === "removed") setChanges((n) => n + 1);
    }),
  );
  const cached = createMemo(() => {
    changes();
    return cache.getQueryData<D>(queryKey());
  });

  if (import.meta.env.DEV) {
    // Under the next address the last person would stand, ready to be saved there.
    createEffect(
      () => {
        const last = keepPrevious() ? (cached() as { id?: unknown } | undefined) : undefined;
        return typeof last?.id === "string";
      },
      (isRecord) => {
        if (!isRecord) return;
        throw new Error(
          `useApiQuery ${JSON.stringify(untrack(queryKey))}: keepPrevious is for lists. This ` +
            "answers one record, and would show the last one under the address of the next.",
        );
      },
    );
    let warned = false;
    createEffect(
      () => {
        const last = cached();
        return last === undefined ? [] : listsIn(read(last));
      },
      (lists) => {
        if (warned || !lists.some(hasUnclearRows)) return;
        warned = true;
        warnAboutRows(untrack(queryKey));
      },
    );
  }

  const answer = createProjection<{
    data: T | undefined;
    isPrevious: boolean;
  }>(
    (shown) => {
      const nothing = { data: undefined, isPrevious: false };
      // Signed out, the previous account's answer must go before the page does.
      if (state() !== "signed-in") return nothing;
      // Not isSuccess: a failed refetch keeps the last answer.
      const last = cached();
      if (last !== undefined) {
        return {
          data: read(structuredClone(last)),
          isPrevious: false,
        };
      }
      if (keepPrevious() && query.isPending && shown.data !== undefined) {
        shown.isPrevious = true;
        return;
      }
      return nothing;
    },
    { data: undefined, isPrevious: false },
  );

  createEffect(
    () => {
      const last = cached();
      if (last !== undefined) watchLists(read(last), () => answer.data);
    },
    () => undefined,
  );

  return {
    get data() {
      return state() === "signed-in" ? answer.data : undefined;
    },
    get isPrevious() {
      return state() === "signed-in" && answer.isPrevious;
    },
    get isPending() {
      return (state() === "unknown" || query.isPending) && coming();
    },
    get error() {
      return state() === "unknown" ? null : query.error;
    },
    refetch: () => void query.refetch(),
  };
}

/**
 * The only way this app reads from the API; oxlint rejects useQuery elsewhere. Nothing is asked
 * before there is a session.
 */
export function useApiQuery<T>(options: () => ApiQueryOptions<T>): ApiQuery<T> {
  const { state } = useSession();
  const query = useQuery(() => {
    const { queryKey, queryFn, enabled, pollEvery, isAlwaysOld } = options();
    return {
      queryKey,
      ...(isAlwaysOld && { staleTime: 0 }),
      queryFn: ({ signal }: { signal: AbortSignal }) => inTime(signal, queryFn),
      enabled: state() === "signed-in" && enabled !== false,
      refetchInterval:
        typeof pollEvery === "function"
          ? (q: { state: { data: unknown } }) => pollEvery(q.state.data as T | undefined) ?? false
          : (pollEvery ?? false),
    };
  });
  return answers(
    query as Result<T>,
    () => options().queryKey,
    () => options().keepPrevious === true,
    (data) => data,
  );
}

/** A part of a list, as every list of the API answers. */
export interface ApiPage<T> {
  /** null where the API has none. */
  items: T[] | null;
  /** How many there are in all, with the same filters. */
  total: number;
  offset: number;
}

export interface ApiInfiniteQueryOptions<T> extends CommonOptions {
  queryFn: (context: { signal: AbortSignal; offset: number }) => Promise<ApiPage<T>>;
}

export interface ApiInfiniteQuery<T> extends ApiQuery<T[]> {
  /** How many there are in all; undefined until the first answer. */
  readonly total: number | undefined;
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
  /** Fetches the next page. Does nothing while one is being fetched. */
  loadMore(): void;
}

/** The rows of all pages. One that moved while they were read is in two of them, and stays once. */
function rowsOf<T>(pages: readonly ApiPage<T>[]): T[] {
  const seen = new Set<unknown>();
  return pages
    .flatMap((page) => page.items ?? [])
    .filter((row) => {
      const { id } = row as { id?: unknown };
      if (id === undefined) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

/** useApiQuery for a list that comes in pages; `data` is every item so far. */
export function useApiInfiniteQuery<T>(
  options: () => ApiInfiniteQueryOptions<T>,
): ApiInfiniteQuery<T> {
  const { state } = useSession();
  const query = useInfiniteQuery(() => {
    const { queryKey, queryFn, enabled } = options();
    return {
      queryKey,
      queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: number }) =>
        inTime(signal, (context) => queryFn({ ...context, offset: pageParam })),
      initialPageParam: 0,
      getNextPageParam: ({ items, offset, total }: ApiPage<T>) => {
        const next = offset + (items?.length ?? 0);
        // Nothing in it is the end, whatever the total says.
        return next > offset && next < total ? next : undefined;
      },
      enabled: state() === "signed-in" && enabled !== false,
    };
  });

  // Not isFetchingNextPage: that only changes once the current event is over.
  let loading = false;

  const result = answers(
    query as Result<{ pages: ApiPage<T>[] }>,
    () => options().queryKey,
    () => options().keepPrevious === true,
    (data) => ({ rows: rowsOf(data.pages), total: data.pages.at(-1)?.total }),
  );

  return {
    get data() {
      return result.data?.rows;
    },
    get total() {
      return result.data?.total;
    },
    get isPrevious() {
      return result.isPrevious;
    },
    get isPending() {
      return result.isPending;
    },
    get error() {
      return result.error;
    },
    refetch: () => result.refetch(),
    get hasMore() {
      return state() === "signed-in" && query.hasNextPage;
    },
    get isLoadingMore() {
      return state() === "signed-in" && query.isFetchingNextPage;
    },
    loadMore: () => {
      if (loading || !query.hasNextPage) return;
      loading = true;
      void query.fetchNextPage().finally(() => {
        loading = false;
      });
    },
  };
}
