interface PageOf<T> {
  items: T[] | null;
  total: number;
}

/** The most the API gives at once. */
export const LARGEST_PAGE = 100;

/**
 * All of a list that is short by its nature, such as the permissions there are. For a list that
 * grows with use take useApiInfiniteQuery.
 */
export async function allOf<T>(ask: (offset: number) => Promise<PageOf<T>>): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const { items, total } = await ask(all.length);
    all.push(...(items ?? []));
    if (!items?.length || all.length >= total) return all;
  }
}
