// What a field looks like, without the forms: for the rare one that stands in none, such as the search
// in a header. From "@qp/ui/form" it would bring all of them along.

const BORDER =
  "rounded-control border border-edge bg-surface text-body text-ink transition-colors hover:border-ink-3";
const HEIGHT = "min-h-12 md:min-h-10";

/** CONTROL and BOX without a label over them. */
export const BARE_CONTROL = [
  "block w-full px-3 py-2",
  BORDER,
  HEIGHT,
  "placeholder:text-ink-3 disabled:bg-sunken disabled:text-ink-2 aria-invalid:border-danger",
].join(" ");

/** An input, a select or a text area. */
export const CONTROL = `mt-1 ${BARE_CONTROL}`;

export const BARE_BOX = [
  "flex w-full items-stretch overflow-hidden",
  BORDER,
  HEIGHT,
  "has-disabled:bg-sunken has-disabled:text-ink-2 has-aria-invalid:border-danger",
  "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ink",
].join(" ");

/** A box that looks like one control and holds more: a sign before the input, a button after it. */
export const BOX = `mt-1 ${BARE_BOX}`;

/** The input in a BOX, which draws the border and the ring for it. */
export const BARE =
  "w-full min-w-0 grow bg-transparent px-3 py-2 outline-none placeholder:text-ink-3";

/** On the desktop, a control as wide as its answer. In two columns it fills its column all the same (kit.css). */
export const SHORT = "short-answer";
export const MEDIUM = "medium-answer";
