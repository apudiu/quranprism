/**
 * A box comes up under the finger that opened it, and a quick second press is meant
 * for the button that was there, not for what is there now. So a press counts only
 * once the box stands still. What matters is when it was made: a slow phone gets to
 * it much later, when the box has long arrived. A key is never too early.
 *
 * Answers whether an event of a pointer was. The box has to keep its animation when
 * that is over (fill "both").
 */
export function ignoreEarly(box: HTMLElement): (e: Event) => boolean {
  // The clock of the animations and that of the events can be seconds apart. A frame
  // has one time, and says it in both.
  let apart: number | undefined;
  requestAnimationFrame((now) => (apart = now - Number(document.timeline?.currentTime ?? now)));

  const isEarly = (e: Event): boolean =>
    // Not in jsdom.
    (box.getAnimations?.() ?? []).some(
      ({ startTime, effect }) =>
        startTime === null ||
        apart === undefined ||
        e.timeStamp - apart < Number(startTime) + Number(effect?.getComputedTiming().endTime ?? 0),
    );

  let isEarlyPress = false;
  box.addEventListener("pointerdown", (e) => void (isEarlyPress = isEarly(e)), true);
  box.addEventListener(
    "click",
    (e) => {
      if (e.detail === 0 || (!isEarlyPress && !isEarly(e))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  return isEarly;
}
