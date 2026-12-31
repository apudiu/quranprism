// The router leads Back to where somebody was as soon as the page is shown. When that is still the
// place of a page that has to be fetched, the document is too short for it: this does it once the
// page is there.
const places = new Map<string, number>();
/** Where the page that is being fetched was left. */
let wanted: { at: string; y: number } | undefined;
let isComing = false;

/** The router counts the steps of the history in it. */
const here = (): string => {
  const { _depth: depth } = (history.state ?? {}) as { _depth?: number };
  return `${depth} ${location.pathname}${location.search}`;
};

/** Notes where somebody is on each page. Once, in the frame; gives what ends it. */
export function notePlaces(): () => void {
  const onScroll = (): void => {
    if (isComing) {
      // Whoever moves meanwhile is not moved again.
      if (scrollY > 0) wanted = undefined;
    } else places.set(here(), scrollY);
  };
  const onBack = (): void => {
    const at = here();
    const y = places.get(at);
    wanted = y === undefined ? undefined : { at, y };
  };
  addEventListener("scroll", onScroll, { passive: true });
  // Before the router hears of it.
  addEventListener("popstate", onBack, { capture: true });
  return () => {
    removeEventListener("scroll", onScroll);
    removeEventListener("popstate", onBack, { capture: true });
  };
}

/** Something else stands where the page will be. Gives what to call once the page is there. */
export function pageIsComing(): () => void {
  isComing = true;
  return () =>
    void requestAnimationFrame(() => {
      isComing = false;
      if (wanted?.at === here()) scrollTo(0, wanted.y);
      wanted = undefined;
    });
}
