/** What a field that holds a number does with its keys, beyond refusing letters. */

import { withoutLetters, type On, type Step } from "../number-keys";

/** What the field in use held before the last key, and what was selected in it. */
let held: { el: HTMLInputElement; value: string; from: number; to: number } | undefined;

export const hold = (el: HTMLInputElement): void => {
  held = { el, value: el.value, from: el.selectionStart ?? 0, to: el.selectionEnd ?? 0 };
};

/** Writes as a person would: the form hears of it, and the caret stands behind it. */
function put(el: HTMLInputElement, value: string, from = value.length, to = from): void {
  el.value = value;
  el.setSelectionRange(from, to);
  hold(el);
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

/** Takes back the letters that came in since the last key. */
export function takeBack(el: HTMLInputElement, isComposed: boolean): void {
  const [was, now] = [held?.el === el ? held : undefined, el.value];
  hold(el);
  if (!was || now === was.value) return;
  const before = was.value;
  let start = 0;
  while (start < before.length && before[start] === now[start]) start++;
  let same = 0;
  const most = Math.min(before.length, now.length) - start;
  while (same < most && before.at(-1 - same) === now.at(-1 - same)) same++;
  const added = now.slice(start, now.length - same);
  const kept = withoutLetters(added);
  if (kept === added) return;
  // Nothing of a number in it: the key does nothing, also not to what was selected.
  if (!kept.trim()) put(el, before, was.from, was.to);
  else if (isComposed)
    put(el, now.slice(0, start) + kept + now.slice(now.length - same), start + kept.length);
}

/** The arrows up and down count. */
export function count(e: On<KeyboardEvent>, next: Step | undefined): void {
  const el = e.currentTarget;
  hold(el);
  const isUp = e.key === "ArrowUp";
  if (!next || !(isUp || e.key === "ArrowDown")) return;
  if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || el.readOnly) return;
  e.preventDefault();
  const value = next(el.value, isUp, stepped);
  if (value !== undefined && value !== el.value) put(el, value);
}

/**
 * One step up or down from a number, on the steps counted from zero: 1.25 goes to
 * 1.5 or 1 in steps of 0.5. undefined where the limit is reached.
 */
export function stepped(
  value: string,
  isUp: boolean,
  { step = "1", min, max }: { step?: string; min?: string; max?: string },
): string | undefined {
  const places = Math.max(...[value, step, min, max].map((n) => n?.split(".")[1]?.length ?? 0));
  const whole = (n: string): bigint => {
    const [left = "0", right = ""] = n.split(".");
    return BigInt(left + right.padEnd(places, "0"));
  };
  const [from, by] = [whole(value || "0"), whole(step)];
  if (by <= 0n) return undefined;
  const rest = ((from % by) + by) % by;
  let to = isUp ? from - rest + by : from - (rest || by);
  if (min !== undefined && to < whole(min)) {
    if (!isUp) return undefined;
    to = whole(min);
  }
  if (max !== undefined && to > whole(max)) {
    if (isUp) return undefined;
    to = whole(max);
  }
  const digits = String(to < 0n ? -to : to).padStart(places + 1, "0");
  const text = places
    ? `${digits.slice(0, -places)}.${digits.slice(-places)}`.replace(/\.?0+$/, "")
    : digits;
  return to < 0n ? `-${text}` : text;
}
