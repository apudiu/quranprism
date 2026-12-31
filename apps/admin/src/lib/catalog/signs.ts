// How the API reads signs of notes and brackets, for what the page has to say before an answer is
// saved: where a sign leads, and how far added words go. The API does not send it. The expressions
// are those of its parse.go: when these change, this changes too.
import type { UnclearPlace } from "@qp/api-client";

import type { Range } from "./marks";

const SIGNS = "*†‡§¶※#^‖٭";
const OPENERS = "\\[［(（{｛〔【〖⟦⦗\uFD3F";
const CLOSERS = "\\]］)）}｝〕】〗⟧⦘\uFD3E";
/** What Go calls a blank in an expression: fewer than JavaScript does. */
const BLANK = "[\\t\\n\\f\\r ]";

/** "[2]", "( 12 )", with the digits of all scripts. */
const BRACKETED = `[\\[［]${BLANK}*(\\p{Nd}{1,3})${BLANK}*[\\]］]|[(（]${BLANK}*(\\p{Nd}{1,3})${BLANK}*[)）]`;
/** Brackets with no letter in them: "[1,2]", "{*}". */
const WORDLESS = new RegExp(`^[<${OPENERS}][^\\p{L}<>${OPENERS}${CLOSERS}]*[>${CLOSERS}]$`, "u");
const SIGNED = new RegExp(`[\\p{N}${SIGNS}]`, "u");
const BRACKET = new RegExp(`[${OPENERS}${CLOSERS}]`, "u");
const ONLY_BLANKS = /^[\s\p{Z}\p{Cf}]*$/u;
const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function digitOf(letter: string): number {
  const raised = RAISED.indexOf(letter);
  if (raised >= 0) return raised;
  if (!/\p{Nd}/u.test(letter)) return -1;
  if (letter >= "0" && letter <= "9") return Number(letter);
  // The digits of a script stand in a row from 0 to 9, and its row begins at a zero.
  let n = 0;
  for (let at = letter.codePointAt(0)! - 1; n < 9; at--, n++) {
    if (!/\p{Nd}/u.test(String.fromCodePoint(at))) break;
  }
  return n;
}

/** The value of digits in any script, or -1. */
export function numberOf(digits: string): number {
  let n = 0;
  for (const letter of digits) {
    const digit = digitOf(letter);
    if (digit < 0) return -1;
    n = Math.min(n * 10 + digit, 1_000_000);
  }
  return digits === "" ? -1 : n;
}

const numbersIn = (text: string): number[] => (text.match(/\p{Nd}+/gu) ?? []).map(numberOf);
const ENDS = new RegExp(`^[^\\p{N}${SIGNS}]+|[^\\p{N}${SIGNS}]+$`, "gu");
/** A sign without its brackets and blanks. */
const bareOf = (sign: string): string => sign.replace(ENDS, "");
const AROUND = new RegExp(`^[<${OPENERS}][\\s\\p{Cf}]*|[\\s\\p{Cf}]*[>${CLOSERS}]$`, "gu");
/** What a note is called by that begins with this. */
const markerOf = (sign: string): string =>
  WORDLESS.test(sign) ? sign.replace(AROUND, "") : bareOf(sign);

/** Whether a note begins with what this sign says. The same rule as leadsTo of the API. */
function leadsTo(sign: string, markers: readonly string[]): boolean {
  const numbers = numbersIn(sign);
  if (numbers.length > 0) {
    return numbers.every((n) =>
      markers.some((one) => numbersIn(one).includes(n) || numberOf(one) === n),
    );
  }
  const bare = bareOf(sign);
  const value = numberOf(bare);
  return (
    bare !== "" &&
    markers.some((one) => one === "" || one === bare || (value >= 0 && numberOf(one) === value))
  );
}

/** Where a sign leads: to a note, to one that begins only if that is answered so, or nowhere. */
export type Leads = "note" | "asked" | "nowhere";

export function whereTo(sign: string, notes: string, places: readonly UnclearPlace[]): Leads {
  const asked = places.filter((one) => one.in === "notes" && one.choices.includes("note"));
  const sure: string[] = [];
  let at = 0;
  for (const line of notes.split("\n")) {
    const blanks = line.length - line.trimStart().length;
    const found = new RegExp(`^(?:${BRACKETED})`, "u").exec(line.slice(blanks));
    const begin = Array.from(notes.slice(0, at + blanks)).length;
    if (found && !asked.some((one) => one.at === begin)) {
      // What stands before the first of them is a note without a number.
      if (sure.length === 0 && !ONLY_BLANKS.test(notes.slice(0, at))) sure.push("");
      sure.push(found[1] ?? found[2]!);
    }
    at += line.length + 1;
  }
  if (sure.length === 0 && !ONLY_BLANKS.test(notes)) sure.push("");
  if (leadsTo(sign, sure)) return "note";
  return leadsTo(sign, [...sure, ...asked.map((one) => markerOf(one.sign))]) ? "asked" : "nowhere";
}

export interface Stretch extends Range {
  /** The bracket that ends it, or where a closing one stands: that before it. None at an end of the text. */
  bracket?: string;
  /** Whether brackets stand in it that do not end it, since they are asked about by themselves or are signs of notes. */
  hasSigns: boolean;
}

/** What becomes added words, when a bracket without a partner is answered so. In code points. */
export function stretchOf(
  raw: string,
  place: UnclearPlace,
  places: readonly UnclearPlace[],
): Stretch | undefined {
  if (place.why !== "open_bracket" && place.why !== "closing_bracket") return undefined;
  const letters = Array.from(raw);
  const taken = new Set<number>();
  const take = (from: number, length: number): void => {
    for (let n = from; n < from + length; n++) taken.add(n);
  };
  let begin = 0;
  for (const one of places) {
    if (one.in !== "text" || one.why === "open_bracket" || one.why === "closing_bracket") continue;
    const isSign = one.why !== "other_brackets" && one.why !== "no_words";
    if (!isSign && !(WORDLESS.test(one.sign) && SIGNED.test(one.sign))) continue;
    const length = Array.from(one.sign).length;
    take(one.at, length);
    // The number of the Ayah in front of the text; "<3>" is never read as one.
    const isNumber =
      (one.why === "printed_number" || one.why === "other_number") && !one.sign.startsWith("<");
    if (isNumber && ONLY_BLANKS.test(letters.slice(0, one.at).join(""))) begin = one.at + length;
  }
  for (const found of raw.matchAll(new RegExp(BRACKETED, "gu"))) {
    take(Array.from(raw.slice(0, found.index)).length, Array.from(found[0]).length);
  }
  const brackets = letters.flatMap((letter, at) =>
    BRACKET.test(letter) && !taken.has(at) ? [at] : [],
  );
  const end = place.at + Array.from(place.sign).length;
  const next = brackets.find((at) => at > place.at);
  const before = brackets.findLast((at) => at < place.at);
  const range =
    place.why === "open_bracket"
      ? { from: place.at, to: next ?? letters.length }
      : { from: before === undefined ? begin : before + 1, to: end };
  const partner = place.why === "open_bracket" ? next : before;
  return {
    ...range,
    bracket: partner === undefined ? undefined : letters[partner],
    hasSigns: letters
      .slice(range.from, range.to)
      .some((letter, n) => BRACKET.test(letter) && taken.has(range.from + n)),
  };
}
