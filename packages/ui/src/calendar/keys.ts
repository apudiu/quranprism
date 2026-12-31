import { isMirrored } from "../direction";
import { addDays, moveMonths, weekEnd, weekStart } from "./days";

/** Where a key leads to in a month of days, or undefined for a key that is not ours. */
export function dayForKey(e: KeyboardEvent, day: string): string | undefined {
  if (e.altKey || e.ctrlKey || e.metaKey) return undefined;
  // The days of a week run as a line does.
  const forward = e.target instanceof Element && isMirrored(e.target) ? -1 : 1;
  switch (e.key) {
    case "ArrowLeft":
      return addDays(day, -forward);
    case "ArrowRight":
      return addDays(day, forward);
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "Home":
      return weekStart(day);
    case "End":
      return weekEnd(day);
    case "PageUp":
      return moveMonths(day, e.shiftKey ? -12 : -1);
    case "PageDown":
      return moveMonths(day, e.shiftKey ? 12 : 1);
  }
  return undefined;
}
