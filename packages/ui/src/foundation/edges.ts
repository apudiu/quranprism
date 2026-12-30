import { onSettled } from "solid-js";

import { isMirrored } from "../direction";

/** So many pixels fade. */
export const FADE = 32;

/** What the row looks like that `useEdges` watches. */
export const EDGES =
  "overflow-x-auto scroll-px-[32px] data-more-left:mask-l-from-[calc(100%-32px)] data-more-right:mask-r-from-[calc(100%-32px)]";

/**
 * A row that is moved sideways fades at the edge behind which it goes on: a phone shows no
 * bar for it. Give the answer to its `ref`, and the row the class EDGES.
 */
export function useEdges(): (row: HTMLElement) => void {
  let row: HTMLElement | undefined;
  onSettled(() => {
    if (!row) return;
    const el = row;
    const look = (): void => {
      // From right to left it counts down from zero.
      const start = Math.abs(el.scrollLeft);
      const end = el.scrollWidth - el.clientWidth - start;
      const [left, right] = isMirrored(el) ? [end, start] : [start, end];
      // A part of a pixel is no tab.
      el.toggleAttribute("data-more-left", left > 1);
      el.toggleAttribute("data-more-right", right > 1);
    };
    // The row gets narrower when a phone is turned, and what is in it wider with larger text.
    const observer = new ResizeObserver(look);
    observer.observe(el);
    for (const inside of el.children) observer.observe(inside);
    el.addEventListener("scroll", look, { passive: true });
    look();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", look);
    };
  });
  return (el) => void (row = el);
}
