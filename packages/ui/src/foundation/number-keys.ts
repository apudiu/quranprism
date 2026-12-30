/** The keys in a field that holds a number. */

import { whenIdle } from "../overlay/on-demand";

/**
 * What cannot stand in a number: all but digits of any script, fractions, signs,
 * points, commas and spaces, also those of Persian.
 */
const NOT_IN_A_NUMBER = /[^\p{Nd}\p{No}\p{Sc}\s.,\u066b\u066c+\-\u2212\u2013/\u2044]/gu;

export const withoutLetters = (text: string): string => text.replace(NOT_IN_A_NUMBER, "");

export type On<E> = E & { currentTarget: HTMLInputElement };
/** The text one step up or down, undefined where there is none. */
export type Step = (
  typed: string,
  isUp: boolean,
  stepped: typeof import("./live/number-keys").stepped,
) => string | undefined;

/** One for the page: it comes with its first number field, once there is nothing better to do. */
let live: typeof import("./live/number-keys") | undefined;
let isAsked = false;
function bring(): void {
  if (isAsked || typeof document === "undefined") return;
  isAsked = true;
  whenIdle(() => {
    void import("./live/number-keys").then(
      (part) => {
        live = part;
      },
      // Without it a letter is said to be wrong, and the arrows do nothing. The next field tries again.
      () => {
        isAsked = false;
      },
    );
  });
}

/**
 * For a field that holds a number: a key that is no part of one does nothing, and
 * the arrows up and down count, as in the browsers' own number field. That one is
 * not used: it takes no commas and no Bangla digits, and turns with the wheel of a
 * mouse.
 *
 * What is pasted stays whole, so that "12 days" is seen and explained instead of
 * becoming 12.
 */
export function onlyNumbers(next?: Step) {
  bring();
  return {
    onBeforeInput(e: InputEvent): void {
      if (e.isComposing || e.inputType !== "insertText" || !e.data) return;
      if ([...e.data].length === 1 && !withoutLetters(e.data)) e.preventDefault();
    },
    onKeyDown: (e: On<KeyboardEvent>): void => live?.count(e, next),
    /** An input method (ibus, a phone's keyboard) cannot be refused a key: its text goes again. */
    onCompositionEnd: (e: On<CompositionEvent>): void => live?.takeBack(e.currentTarget, true),
    /** Some extensions of the browser (Google Input Tools) keep the key and write the text themselves. */
    onInput(e: On<InputEvent>): void {
      if (e.isComposing) return;
      if (/^insertFrom/.test(e.inputType ?? "")) live?.hold(e.currentTarget);
      else live?.takeBack(e.currentTarget, false);
    },
  };
}
