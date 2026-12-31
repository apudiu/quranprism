import { ASKS_TO_CLOSE, atRiskIn } from "@qp/ui/overlay";
import { useBeforeLeave, useLocation } from "@solidjs/router";
import { createEffect, createSignal, onSettled, untrack, type Accessor } from "solid-js";

import { focusHeading } from "~/lib/focus";
import { isPageHidden } from "~/lib/page";

/**
 * Below this a sheet covers the page, and Back is what people press to get rid of
 * it. So the sheet has an entry of its own in the history, and so has everything
 * that opens over it: Back takes one away, and with it what is on top. The page
 * and the router never notice. A desktop has none: a menu there is beside the
 * page, and Back leaves it.
 */
const COVERED = "(width < 64rem)";

/** A button that opens a menu. */
const OPENS_MENU = "[aria-haspopup=dialog]";

/** Which entry of a menu this is, counted from the page: 0 is the page itself. */
const height = (): number => (history.state as { _menu?: number } | null)?._menu ?? 0;

/** Only one menu is open at a time. All of this is written in the browser alone. */
let open: { shut: () => void } | null = null;
let isCovered = false;
/** All that is open now, on any page, the oldest first. */
const layers = new Set<object>();
/** What was open before the menu, and is not over it. */
let below: ReadonlySet<object> = new Set();
/** The boxes on the page then. */
let behind: ReadonlySet<Element> = new Set();
/** How many of our entries are on top of the page's. */
let entries = 0;
/** Entries are on their way out: the browser says when they are gone. */
let isLeaving = false;
/** The address as the router knows it. */
let routed: string | undefined;
/** What waits until our entries are gone, such as the way to another page. */
let next: (() => void) | null = null;
/** Somebody followed a link in a menu, and has done nothing since. */
let hasGone = false;
/** By what they do next, and not after a while: a slow phone takes longer to close it. */
const stopWaiting = (): void => {
  hasGone = false;
  for (const type of ["pointerdown", "keydown"])
    window.removeEventListener(type, stopWaiting, true);
};

const boxes = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[role=dialog]:not([data-closed])"),
];

/** A form in the sheet, or in what was opened over it, holds something typed or is being saved. */
const isAtRisk = (): boolean =>
  open !== null && boxes().some((box) => !behind.has(box) && atRiskIn(box) !== undefined);

/** The menu counts from the press on: its own layer reports a moment later. */
function wanted(): number {
  if (!open || !isCovered) return 0;
  return Math.max(1, [...layers].filter((layer) => !below.has(layer)).length);
}

/** Brings the history in line with what is open. */
function sync(): void {
  // Where the next page is on its way, a step in the history would call it off.
  if (isLeaving || isPageHidden()) return;
  const count = wanted();
  if (entries > count) {
    isLeaving = true;
    history.go(count - entries);
    return;
  }
  while (entries < count) {
    entries++;
    // With what the router keeps there: for it nothing has changed.
    history.pushState({ ...(history.state as object | null), _menu: entries }, "");
  }
  const go = next;
  next = null;
  go?.();
}

function shut(): void {
  const menu = open;
  open = null;
  menu?.shut();
}

/**
 * Closes what is on top as Escape does: it may ask about what was typed first, or
 * refuse while something is being saved. Then it stays, and keeps its entry.
 */
function closeTop(): void {
  if (wanted() <= 1 && !isAtRisk()) {
    shut();
    return;
  }
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
}

function onPop(e: PopStateEvent): void {
  const now = height();
  if (now === 0 && entries === 0 && !isLeaving) return;
  // Only a step between our entries is hidden from the router: it has to see a
  // step to another page.
  const isOurs = location.href === routed;
  if (isOurs) e.stopImmediatePropagation();
  routed = location.href;

  const pressed = isLeaving ? 0 : entries - now;
  isLeaving = false;
  entries = now;
  if (pressed <= 0) {
    // They are gone. Or it was a step on to an entry of what is closed: the router
    // looks at the page first.
    if (isOurs) sync();
    else setTimeout(sync);
    return;
  }
  if (now === 0 && !isAtRisk()) shut();
  else closeTop();
  // What closes says so only once Solid has gone through it.
  setTimeout(sync);
}

/** Called by each form, inside the router. */
export function guardLeave(isUnsaved: () => boolean, ask: (leave: () => void) => void): void {
  useBeforeLeave((e) => {
    if (e.defaultPrevented || !isUnsaved()) return;
    e.preventDefault();
    ask(() => {
      const go = (): void => e.retry(true);
      if (entries === 0 && !isLeaving) return go();
      // As for a link in a menu: our entries go first, and the question has one too.
      next = go;
      shut();
      sync();
    });
  });
}

/** For the shared parts: everything that opens says so. */
export function onLayer(): () => void {
  const layer = {};
  layers.add(layer);
  sync();
  return () => {
    layers.delete(layer);
    sync();
  };
}

/**
 * The state of one menu or sheet of the frame, or of a sheet on a page. On a phone and a
 * tablet Back closes it and the page stays; what was opened over it goes first, and what was
 * typed in it is asked about. Another page closes it, whoever led there.
 */
export function useMenu(): {
  isOpen: Accessor<boolean>;
  open: () => void;
  close: () => void;
  /** Closes it because somebody followed a link in it: the focus goes to the page. */
  go: () => void;
} {
  const [isOpen, setOpen] = createSignal(false);
  const location = useLocation();
  const me = { shut: () => void setOpen(false) };

  onSettled(() => {
    // Before the router, which listens on the same object.
    window.addEventListener("popstate", onPop, { capture: true });
    // The page was loaded again, or the frame built anew, while a menu was open.
    if (!isLeaving && !open) {
      entries = height();
      routed = window.location.href;
      sync();
    }
    return () => {
      if (open === me) open = null;
    };
  });

  // The entries go first, or they would stay in the history under the next page.
  useBeforeLeave((e) => {
    // A number is a step in the history, which has been taken already.
    if ((entries === 0 && !isLeaving) || e.defaultPrevented || typeof e.to === "number") return;
    // The form in it asks, and it can do so only while it is there.
    if (isAtRisk()) return;
    e.preventDefault();
    next = () => e.retry();
    shut();
    sync();
  });

  let shown = untrack(() => location.pathname);
  createEffect(
    () => location.pathname + location.search + location.hash,
    () => {
      routed = window.location.href;
      const path = untrack(() => location.pathname);
      if (path === shown) return;
      shown = path;
      if (open !== me) return;
      // Whatever led here did not wait for the entries, so they are not on top now.
      if (!isLeaving) entries = 0;
      shut();
    },
  );

  const close = (): void => {
    if (open !== me) return;
    shut();
    sync();
  };
  return {
    isOpen,
    open: () => {
      if (open === me) return;
      // A sheet beside a list leaves the page in use, and something may be typed in it.
      if (isAtRisk()) {
        // Not with Escape: the Enter that led here is still down, and Escape counts only alone.
        const box = document.querySelector("[role=dialog]:not([data-closed])");
        box?.dispatchEvent(new Event(ASKS_TO_CLOSE));
        return;
      }
      shut();
      open = me;
      below = new Set(layers);
      behind = new Set(boxes());
      isCovered = matchMedia(COVERED).matches;
      routed = window.location.href;
      setOpen(true);
      sync();
    },
    close,
    go: () => {
      hasGone = true;
      for (const type of ["pointerdown", "keydown"])
        window.addEventListener(type, stopWaiting, true);
      close();
      // Pressed before the menu had taken the focus: nothing will give it back.
      if (document.activeElement?.matches(OPENS_MENU)) focusHeading();
    },
  };
}

/**
 * A menu gives the focus back to its button when it closes. After a link in it
 * that is the wrong place: the person is on another page, and starts there. The
 * frame calls this with every focus.
 */
export function toHeading(e: FocusEvent): void {
  if (!hasGone || !(e.target as Element).matches(OPENS_MENU)) return;
  stopWaiting();
  focusHeading();
}
