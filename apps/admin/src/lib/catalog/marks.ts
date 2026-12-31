// Where something stands in the text of a publisher. The API counts characters as Unicode does (code
// points); a string of JavaScript counts a rare Chinese sign or an emoji as two. Only this file turns
// the one into the other: a place that is marked one letter off would be answered for another letter.

/** A part of a text, in code points, `to` not in it. */
export interface Range {
  from: number;
  to: number;
}

export interface Piece {
  text: string;
  /** The ranges it lies in, by their place in the list that was given. */
  of: number[];
}

/**
 * The text in pieces at the ends of all ranges. In a row they are the text, to the last letter. A
 * range without a letter in it is an empty piece, so that something can be shown there.
 */
export function cutAt(text: string, ranges: readonly Range[]): Piece[] {
  const letters = Array.from(text);
  const ends = new Set([0, letters.length]);
  for (const { from, to } of ranges) ends.add(from).add(to);
  const at = [...ends].filter((n) => n <= letters.length).toSorted((a, b) => a - b);
  const indexes = ranges.map((range, index) => ({ ...range, index }));
  return at.flatMap((from, n) => {
    const empty = indexes.filter((one) => one.from === from && one.to === from);
    const to = at[n + 1];
    return [
      ...(empty.length > 0 ? [{ text: "", of: empty.map((one) => one.index) }] : []),
      ...(to === undefined
        ? []
        : [
            {
              text: letters.slice(from, to).join(""),
              of: indexes.filter((one) => one.from <= from && to <= one.to).map((one) => one.index),
            },
          ]),
    ];
  });
}

/** How the API shortens what it repeats: 200 characters, and how many there were. */
const SHORTENED = /^([^]*)… \(cut, (\d+) characters\)$/u;

/**
 * Where a place of a finding is, or undefined when what stands there is not what the API says. Then
 * nothing may be marked: a mark on another letter is worse than none.
 */
export function rangeOf(text: string, place: { at: number; sign: string }): Range | undefined {
  const letters = Array.from(text);
  const stands = (sign: string): boolean => {
    const wanted = Array.from(sign);
    return letters.slice(place.at, place.at + wanted.length).join("") === sign;
  };
  if (place.at < 0 || place.at > letters.length) return undefined;
  if (stands(place.sign)) {
    return { from: place.at, to: place.at + Array.from(place.sign).length };
  }
  const cut = SHORTENED.exec(place.sign);
  if (!cut || !stands(cut[1]!)) return undefined;
  const to = place.at + Number(cut[2]);
  return to <= letters.length ? { from: place.at, to } : undefined;
}

/** What "U+200B" stands for; anything else is itself. */
export function signText(sign: string): string {
  const code = /^U\+([0-9A-F]{4,6})$/.exec(sign);
  return code ? String.fromCodePoint(Number.parseInt(code[1]!, 16)) : sign;
}

/** Every place where one of these signs stands. */
export function rangesOf(text: string, signs: readonly string[]): Range[] {
  const letters = Array.from(text);
  return signs
    .map((sign) => Array.from(signText(sign)))
    .filter((sign) => sign.length > 0)
    .flatMap((sign) =>
      letters.flatMap((_, from) =>
        sign.every((letter, n) => letters[from + n] === letter)
          ? [{ from, to: from + sign.length }]
          : [],
      ),
    )
    .toSorted((a, b) => a.from - b.from || a.to - b.to);
}

/** Words in round brackets, also the wide ones of Chinese. Only to be looked at: what counts, the API says. */
export function roundBrackets(text: string): Range[] {
  return [...text.matchAll(/[(（][^()（）]*\p{L}[^()（）]*[)）]/gu)].map((found) => {
    const from = Array.from(text.slice(0, found.index)).length;
    return { from, to: from + Array.from(found[0]).length };
  });
}

/** What nobody sees, or takes for a common blank: controls, joiners, marks of direction, blanks of other widths. */
const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u00a0\u034f\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200a\u202f\u205f\u2800\u3000\u3164\ufe00-\ufe0f\uffa0\ufffd]/u;

export const isUnseen = (letter: string): boolean => UNSEEN.test(letter);

/** "U+200B" */
export const codeOf = (letter: string): string =>
  `U+${letter.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** The text with each letter that nobody sees by itself. In a row they are the text. */
export function unseenIn(text: string, isBlankToo = false): { text: string; code?: string }[] {
  const parts: { text: string; code?: string }[] = [];
  for (const letter of text) {
    const last = parts.at(-1);
    if (isUnseen(letter) || (isBlankToo && letter === " ")) {
      parts.push({ text: letter, code: codeOf(letter) });
    } else if (last && last.code === undefined) last.text += letter;
    else parts.push({ text: letter });
  }
  return parts;
}

/**
 * Where a place of a text field is in the text that was put into it. A field makes one line end of
 * "\r\n" and of "\r", so behind the first of them it counts otherwise. Never inside a letter that
 * JavaScript counts as two.
 */
export function placeInText(text: string, inField: number): number {
  let at = 0;
  for (let seen = 0; at < text.length && seen < inField; seen++) {
    at += text.startsWith("\r\n", at) ? 2 : 1;
  }
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff && at > 0 ? at + 1 : at;
}

export type RunKind = "text" | "added" | "note" | "label";
export interface Run {
  k: RunKind;
  s: string;
}

/** The pieces of a text that somebody divides by hand, after they said what a stretch of it is. */
export function markRun(runs: readonly Run[], from: number, to: number, k: RunKind): Run[] {
  if (from >= to) return [...runs];
  const text = runs.map((run) => run.s).join("");
  const kept = (begin: number, end: number): Run[] => {
    let at = 0;
    return runs.flatMap((run) => {
      const start = at;
      at += run.s.length;
      const s = text.slice(Math.max(start, begin), Math.min(at, end));
      return Math.max(start, begin) < Math.min(at, end) ? [{ k: run.k, s }] : [];
    });
  };
  const all = [...kept(0, from), { k, s: text.slice(from, to) }, ...kept(to, text.length)];
  // Two pieces of the translation beside each other are one. Two signs of notes are two.
  return all.reduce<Run[]>((joined, run) => {
    const last = joined.at(-1);
    if (last?.k === "text" && run.k === "text")
      joined[joined.length - 1] = { k: "text", s: last.s + run.s };
    else joined.push(run);
    return joined;
  }, []);
}
