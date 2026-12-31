import type { Range } from "./testing-model";

/**
 * What a listener must have heard, whatever they did: in each item and language every Ayah at
 * least once from the place on where they began, and a range as often as they asked for. It looks
 * only at what somebody does and at what sounded. How the player gets there it does not know, so
 * it says nothing about files that are heard once more than needed.
 */

export interface Piece {
  item: number;
  voice: string;
  from: number;
  to: number;
  from_ms: number;
  to_ms: number;
  length_ms: number;
}

/** From one move by hand to the next. Coming back later goes on with the same stretch. */
interface Stretch {
  /** The first of its pieces. */
  at: number;
  item: number;
  ayah: number;
  /** The languages that could be heard, and from which piece on. */
  stacks: { at: number; voices: string[] }[];
  range: { at: number; range: Range; times: number; item: number; ayah: number } | null;
}

interface Whole {
  item: number;
  voice: string;
  from: number;
  to: number;
  /** The last piece of it. */
  at: number;
}

const languageOf = (voice: string): string => voice.split("-")[0] ?? "";
const ayahsOf = ({ from, to }: Range): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at);

/** The files that were heard from beginning to end, perhaps in several pieces. */
function wholeFiles(pieces: Piece[], first: number): Whole[] {
  const until = new Map<string, number>();
  return pieces.flatMap(({ item, voice, from, to, from_ms, to_ms, length_ms }, at) => {
    const name = `${item} ${voice} ${from}`;
    const goesOn = from_ms === 0 || until.get(name) === from_ms;
    until.set(name, goesOn ? to_ms : -1);
    return at >= first && goesOn && to_ms === length_ms ? [{ item, voice, from, to, at }] : [];
  });
}

export class Owed {
  readonly pieces: Piece[] = [];
  #stretch: Stretch;

  constructor(
    private readonly items: Range[],
    /** The files of every voice that turns up. */
    private readonly files: Range[],
    voices: string[],
  ) {
    this.#stretch = this.#begin(0, items[0]?.from ?? 1, voices);
  }

  #begin(item: number, ayah: number, voices: string[]): Stretch {
    const at = this.pieces.length;
    return { at, item, ayah, stacks: [{ at, voices }], range: null };
  }

  /**
   * From now on these voices can be heard. Everything off for a moment is not told here: nothing
   * goes on then, and nobody is left out because of it.
   */
  switchTo(voices: string[]): void {
    this.#stretch.stacks.push({ at: this.pieces.length, voices });
  }

  /** Somebody goes elsewhere. What was left out before that is missing. */
  move(item: number, ayah: number): string[] {
    const missing = this.missing(false);
    this.#stretch = this.#begin(item, ayah, this.#stretch.stacks.at(-1)?.voices ?? []);
    return missing;
  }

  /** Chosen in this item, with this Ayah on the page. */
  repeat(range: Range, times: number, item: number, ayah: number): void {
    this.#stretch.range = { at: this.pieces.length, range, times, item, ayah };
  }

  /** The rounds cannot be counted any more: another repeat, or the page was opened again. */
  forgetRounds(): void {
    this.#stretch.range = null;
  }

  /** The items in runs of Ayahs that no file of any voice crosses: no passage is larger. */
  #runs(): (Range & { item: number })[] {
    return this.items.flatMap(({ from, to }, item) => {
      const runs: (Range & { item: number })[] = [];
      for (let ayah = from; ayah <= to; ayah = (runs.at(-1)?.to ?? ayah) + 1) {
        const run = { item, from: ayah, to: ayah };
        for (let size = -1; size !== run.to - run.from;) {
          size = run.to - run.from;
          for (const file of this.files) {
            if (file.to < run.from || file.from > run.to) continue;
            run.from = Math.min(run.from, file.from);
            run.to = Math.max(run.to, file.to);
          }
        }
        runs.push(run);
      }
      return runs;
    });
  }

  missing(isOver: boolean): string[] {
    const { at: first, item: firstItem, ayah: firstAyah, stacks, range } = this.#stretch;
    const pieces = this.pieces.slice(first);
    const last = pieces.at(-1);
    if (!last && !isOver) return [];
    const runs = this.#runs();
    const runOf = (item: number, ayah: number): number =>
      runs.findIndex((run) => run.item === item && ayah <= run.to);
    const heard = wholeFiles(this.pieces, first);
    const count = (language: string, item: number, ayah: number, from = 0, to = Infinity): number =>
      heard.filter(
        (file) =>
          languageOf(file.voice) === language &&
          file.item === item &&
          file.from <= ayah &&
          ayah <= file.to &&
          file.at >= from &&
          file.at < to,
      ).length;
    // How far everything has to be there: up to the run in which it broke off.
    const end = isOver || !last ? runs.length : runOf(last.item, last.from);

    const missing: string[] = [];
    const need = (language: string, item: number, ayah: number): void => {
      if (count(language, item, ayah) === 0) missing.push(`${language} ${ayah} of item ${item}`);
    };

    const languages = new Set(stacks.flatMap(({ voices }) => voices.map(languageOf)));
    for (const language of languages) {
      const isOn = ({ voices }: { voices: string[] }): boolean =>
        voices.some((voice) => languageOf(voice) === language);
      const since = stacks.findLastIndex((stack) => !isOn(stack)) + 1;
      const stack = stacks[since];
      if (!stack) continue;
      // Who comes later begins with the next passage (S61): not in the run that is being read,
      // and perhaps the one after it has begun as well.
      const before = this.pieces.slice(first, stack.at).at(-1);
      const now = before ? runOf(before.item, before.from) : runOf(firstItem, firstAyah);
      const start = since === 0 ? runOf(firstItem, firstAyah) : now + 2;
      runs.slice(start, end).forEach((run) => {
        const own = this.items[run.item];
        for (const ayah of ayahsOf(run)) {
          const isBefore = run.item === firstItem && ayah < firstAyah;
          if (own && ayah >= own.from && ayah <= own.to && !isBefore)
            need(language, run.item, ayah);
        }
      });

      // `PB-20`: joined Ayahs that reach out of the item are heard in every language, as long as
      // the one that joined them is there.
      if (since > 0) continue;
      for (const file of heard) {
        const own = this.items[file.item];
        const lastOfItem = this.pieces.findLastIndex(({ item }) => item === file.item);
        const stays = stacks.every(
          ({ at, voices }, place) =>
            voices.includes(file.voice) ||
            at > lastOfItem ||
            (stacks[place + 1]?.at ?? Infinity) <= file.at,
        );
        const isDone = runOf(file.item, file.from) < end;
        const reachesOut =
          own &&
          file.from <= own.to &&
          file.to >= own.from &&
          (file.from < own.from || file.to > own.to);
        if (reachesOut && stays && isDone)
          for (const ayah of ayahsOf(file)) need(language, file.item, ayah);
      }

      if (!range || !isOver) continue;
      const { item, ayah: at } = range;
      const own = this.items[item];
      for (const ayah of ayahsOf(range.range)) {
        if (!own || ayah < own.from || ayah > own.to) continue;
        // The round that was playing counts as the first one, with what was heard of it before.
        const isPast = ayah < at || count(language, item, ayah, first, range.at) > 0;
        const rounds = count(language, item, ayah, range.at);
        if (rounds < range.times - (isPast ? 1 : 0))
          missing.push(`${language} ${ayah}: ${rounds} of ${range.times} rounds`);
      }
    }
    return missing;
  }
}
