// Back to a list shows the rows that were in sight. The router scrolls to the
// pixel it was at, which is another row: the blocks that the browser has not laid
// out yet are only about as high as they will be.

interface Place {
  scrollY: number;
  /** The first row in sight, and how far below the top it stood. */
  key: string;
  top: number;
}

/** By address and list. In memory only: a sign-out loads a new page. */
const places = new Map<string, Place>();
const MOST = 50;

/** How long after the rows appear the router may take to scroll. */
const RETURNS_WITHIN = 1_000;

export interface Rows {
  /** The groups of rows, in their order. */
  groups: () => readonly HTMLElement[];
  keyOf: (row: Element) => string | undefined;
  rowOf: (key: string) => HTMLElement | undefined;
}

function firstInSight({ groups, keyOf }: Rows): { key: string; top: number } | undefined {
  // Asking a group for its place does not make the browser lay out its rows.
  const group = groups().find((g) => g.getBoundingClientRect().bottom > 0);
  for (const row of group?.children ?? []) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom <= 0) continue;
    const key = keyOf(row);
    return key === undefined ? undefined : { key, top };
  }
  return undefined;
}

/** Remembers the place from now on, and goes back to it once. Answers with how to stop. */
export function keepPlace(list: string, rows: Rows): () => void {
  // Read each time: a filter changes the address. On the way out it is the next
  // page's by the time this list hears of the scroll to the top.
  const name = (): string => `${location.pathname}${location.search} ${list}`;
  let back = places.get(name());
  let frame = 0;
  /** The scrolling is ours for some frames, and no news. */
  let isGoingBack = false;

  const remember = (): void => {
    const at = window.scrollY > 0 ? firstInSight(rows) : undefined;
    places.delete(name());
    if (!at) return;
    places.set(name(), { ...at, scrollY: window.scrollY });
    if (places.size > MOST) places.delete(places.keys().next().value!);
  };
  /** Laying out what comes in sight can move it again. */
  const goBack = ({ key, top }: Omit<Place, "scrollY">, tries = 6): void => {
    const row = rows.rowOf(key);
    const by = row ? row.getBoundingClientRect().top - top : 0;
    if (Math.abs(by) >= 1) window.scrollBy(0, by);
    isGoingBack = tries > 1 && row !== undefined;
    if (isGoingBack) frame = requestAnimationFrame(() => goBack({ key, top }, tries - 1));
    else remember();
  };
  const onScroll = (): void => {
    if (isGoingBack) return;
    const place = back;
    if (place) {
      const end = document.documentElement.scrollHeight - window.innerHeight;
      // Not to where it was, so it is a person, or a new visit that starts at the top.
      const isReturn = Math.abs(window.scrollY - Math.min(place.scrollY, end)) <= 2;
      back = undefined;
      if (isReturn) {
        goBack(place);
        return;
      }
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(remember);
  };
  const timer = setTimeout(() => (back = undefined), RETURNS_WITHIN);
  window.addEventListener("scroll", onScroll, { passive: true });
  // The router may have been there first.
  if (back && window.scrollY > 0) onScroll();
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScroll);
  };
}
