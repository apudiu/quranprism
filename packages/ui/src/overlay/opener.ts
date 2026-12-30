/**
 * Where the focus goes back to when a dialog closes. The entry of a menu that
 * opened it is gone by then, so it is the menu's button instead.
 */
export function currentOpener(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const menu = active.closest("[role=menu]");
  return menu ? document.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`) : active;
}

/**
 * Whether somebody is in a box already. A box gets its focus two frames after it is
 * there, which is long on a slow phone: whoever went to a field by then stays in it. What
 * they type would otherwise go on in the first field.
 */
export const isInside = (box: HTMLElement | undefined): boolean =>
  !!box && box !== document.activeElement && box.contains(document.activeElement);

/** An event for a sheet beside a list, which asks about what was typed before it goes. */
export const ASKS_TO_CLOSE = "qp-asks-to-close";

/** A box that is closed and still to be seen for a moment. */
export const CLOSING = "[role=dialog][data-closed], [role=alertdialog][data-closed]";

const nobodyHasIt = (): boolean =>
  !document.activeElement || document.activeElement === document.body;

/** Or the button that was pressed has it, in the box that is on its way out. */
const isLost = (): boolean => nobodyHasIt() || document.activeElement?.closest(CLOSING) != null;

const BOXES = "[role=dialog], [role=alertdialog]";

/** As long as a box may take to go, at 60 frames in a second. */
const FRAMES = 60;

/**
 * Gives the focus to what a save left behind, and brings it into view. The box that was
 * open for it goes first, and gives the focus back to its button: this waits for that. Whoever
 * presses or fills in something else by then keeps it: a menu closes when it loses the focus,
 * and so does the list of a search. Text can come without a key, from a voice or a paste, and a
 * screen reader goes into a field without either: what is said next would be lost.
 */
export function takeFocus(to: () => HTMLElement | undefined): void {
  const goneOn = new AbortController();
  const options = { capture: true, signal: goneOn.signal };
  for (const kind of ["pointerdown", "keydown", "input"]) {
    document.addEventListener(kind, () => goneOn.abort(), options);
  }
  document.addEventListener(
    "focusin",
    ({ target }) => {
      const field = (target as Element).closest("input, textarea, select");
      // A box that goes gives the focus back, and that is nobody's wish.
      if (field && !field.closest(BOXES)) goneOn.abort();
    },
    options,
  );
  const look = (frames: number): void => {
    requestAnimationFrame(() => {
      if (goneOn.signal.aborted) return;
      const el = to();
      if (el?.isConnected && document.querySelector(BOXES)) {
        if (frames > 0) look(frames - 1);
        else goneOn.abort();
        return;
      }
      goneOn.abort();
      if (!el?.isConnected) return;
      el.scrollIntoView?.({ block: "start" });
      el.focus({ preventScroll: true });
    });
  };
  look(FRAMES);
}

/** The heading of the page, which says where one is. */
function toHeading(): void {
  document.querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true });
}

/** How long a list may take to be read again after something was deleted from it. */
const GONE_WITHIN = 30_000;

/**
 * Gives the focus back to what opened a dialog. If that is gone, or goes a moment
 * later with the row that was deleted, the heading gets it: a keyboard would
 * otherwise start again at the top of the page.
 */
export function giveBack(opener: HTMLElement | null): void {
  // A question and the dialog it stood over close together. The dialog may have
  // given the focus to its own opener already, and that of the question is still
  // there for a moment, on its way out: taking it would lose the focus with it.
  if (opener?.closest(CLOSING) && !nobodyHasIt()) {
    return;
  }
  if (!opener?.isConnected || opener === document.body) {
    // Two boxes may close at once, and the other has its opener still.
    if (isLost()) toHeading();
    return;
  }
  opener.focus({ preventScroll: true });
  if (document.activeElement !== opener) {
    // It is there and cannot be seen, such as a button of the bar for ticked rows.
    if (isLost()) toHeading();
    return;
  }
  const stop = (): void => {
    observer.disconnect();
    clearTimeout(timer);
    opener.removeEventListener("blur", onBlur);
  };
  // A browser may say blur for what is taken away, too.
  const onBlur = (): void => queueMicrotask(() => opener.isConnected && stop());
  const observer = new MutationObserver(() => {
    if (opener.isConnected) return;
    stop();
    if (nobodyHasIt()) toHeading();
  });
  const timer = setTimeout(stop, GONE_WITHIN);
  opener.addEventListener("blur", onBlur);
  observer.observe(document.body, { childList: true, subtree: true });
}
