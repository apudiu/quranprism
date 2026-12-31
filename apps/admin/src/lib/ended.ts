import { createSignal } from "solid-js";

/**
 * A session ended, and somebody who was inside a moment ago is at the sign-in page.
 * `hadTyped`: something was typed and not saved, which goes with the page.
 */
export interface Ended {
  hadTyped: boolean;
  /** Not run out: somebody disabled the account (ACC-7). */
  isDisabled?: boolean;
}

/**
 * The way there is a page load, so it waits in the storage of this tab and is read once.
 * Not in the address: that stays in the history, and anybody can write one.
 */
const KEY = "qp.admin.ended";

const [ended, setEnded] = createSignal<Ended | null>(null);
export { ended };

export function noteEnded(why: Ended): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(why));
  } catch {
    // Storage is blocked. They are signed out all the same.
  }
}

/** Once the sign-in page is there: what the page before it had to say. */
export function recallEnded(): void {
  try {
    const why = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Ended | null;
    sessionStorage.removeItem(KEY);
    if (why) setEnded(why);
  } catch {
    // Blocked, or not ours.
  }
}

/** Somebody signs in, and it need not be the one it was about. */
export function forgetEnded(): void {
  setEnded(null);
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}
