import type { JSX } from "@solidjs/web";
import { Show, onSettled } from "solid-js";

import { onDemand } from "./on-demand";

const load = () => import("./live/toaster");
/** Puts the place of the messages on the page: one can come before anybody has touched it. */
let show: (() => void) | undefined;

/**
 * Says that something is done: "Playlist shared". Never an error: those stay
 * where they happened. Without a connection nothing appears, and nothing was
 * done either.
 */
export function showToast(text: string): void {
  show?.();
  load().then(
    (part) => part.addToast(text),
    () => undefined,
  );
}

/** Takes every message away. They outlive the app that said them, which a test has to know. */
export function clearToasts(): Promise<void> {
  return load().then(
    (part) => part.clearAll(),
    () => undefined,
  );
}

/**
 * Says for what something waits that was pressed, until the answer is called. For what
 * has no place of its own to say it, such as a button in a row.
 */
export function showWait(text: string): () => void {
  let isOver = false;
  let close: (() => void) | undefined;
  show?.();
  load().then(
    (part) => {
      if (!isOver) close = part.addWait(text);
    },
    () => undefined,
  );
  return () => {
    isOver = true;
    close?.();
  };
}

/** Where the messages appear. Once, around the whole app. */
export function Toaster(): JSX.Element {
  const [live, , bring] = onDemand(load);
  onSettled(() => {
    show = bring;
    return () => {
      if (show === bring) show = undefined;
    };
  });
  return (
    <Show when={live()} keyed>
      {({ ToastRegion }) => <ToastRegion />}
    </Show>
  );
}
