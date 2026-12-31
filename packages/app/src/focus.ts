/** What had the focus goes away, and a page comes for it. Only the browser writes it. */
let isLost = false;
/** Before a page is built anew: the button that was pressed goes with the old one. */
export const headingGetsFocus = (): void => void (isLost = true);
/** For a page that comes: whether its heading takes the focus over. */
export function takesFocus(): boolean {
  const takes = isLost;
  isLost = false;
  return takes;
}

/** To the heading, where a new page begins too. */
export function focusHeading(): void {
  document.querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true });
}
