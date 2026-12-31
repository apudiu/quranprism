import { createSignal, onSettled, untrack, type Accessor } from "solid-js";

import { useUi } from "../provider";

/** Once the page is live and has nothing better to do. Gives what takes it back. */
export const whenIdle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }
  // Safari.
  const id = setTimeout(run, 200);
  return () => clearTimeout(id);
};

const SIGNS_OF_USE = ["pointerdown", "keydown", "focusin"] as const;

/**
 * Once somebody touches the page, presses a key or moves to a control, and after that as soon as there
 * is nothing better to do. Gives what takes it back.
 */
export function whenUsed(run: () => void): () => void {
  if (navigator.userActivation?.hasBeenActive) return whenIdle(run);
  const stop = (): void => {
    for (const sign of SIGNS_OF_USE) window.removeEventListener(sign, used, { capture: true });
  };
  const used = (): void => {
    stop();
    run();
  };
  for (const sign of SIGNS_OF_USE) {
    window.addEventListener(sign, used, { capture: true, passive: true });
  }
  return stop;
}

/** Between one try and the next, twice as long each time. */
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 60_000;

/**
 * Loads the part of a component that only an open popup needs: once the page is
 * live and has nothing better to do, or with the first sign of use where the app wants
 * that (`loadsParts`), or at once when `get` is called.
 *
 * What it loads is created in the browser alone. Kobalte's parts write inline
 * styles into the server's HTML, which the page policy refuses, and its menu
 * button does not survive hydration.
 *
 * When it does not load, the first element stays undefined: a dialog that cannot load
 * must not take the page with it. The next call tries again, and without one it is tried
 * when the network is back and after a pause, since a part may have to say something by
 * itself. The page says that it failed when somebody asked for it with `get`, and not when
 * the third one brought it, for what comes by itself.
 */
export function onDemand<T>(
  load: () => Promise<T>,
): readonly [Accessor<T | undefined>, () => Promise<T | undefined>, () => void] {
  const ui = useUi();
  const [part, setPart] = createSignal<T>();
  let gone = false;
  const bring = async (isAsked: boolean): Promise<T | undefined> => {
    try {
      const loaded = await load();
      // The first stays: another object would build an open popup anew.
      if (!gone) setPart((now) => now ?? loaded);
      if (isAsked) ui.partFailed(false);
      return loaded;
    } catch {
      if (isAsked && !gone) ui.partFailed(() => void bring(true));
      return undefined;
    }
  };
  onSettled(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pause = FIRST_PAUSE_MS;
    const look = async (): Promise<void> => {
      clearTimeout(timer);
      if (gone || untrack(part) !== undefined || (await bring(false)) !== undefined || gone) return;
      timer = setTimeout(() => void look(), pause);
      pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    };
    const again = (): void => void look();
    const cancel = ui.loadsParts === "when used" ? whenUsed(again) : whenIdle(again);
    window.addEventListener("online", again);
    return () => {
      gone = true;
      cancel();
      clearTimeout(timer);
      window.removeEventListener("online", again);
    };
  });
  return [part, () => bring(true), () => void bring(false)];
}
