import type { SurahAnswer } from "./contracts";

/**
 * A listener who follows the PRD by hand: which files are heard, in which order, when somebody
 * switches languages, jumps, comes back later, or a voice is withdrawn. It is written from
 * `docs/prd/playback.md` and `SETTLED.md`, thinks in Ayahs and files, and knows nothing of
 * states, commands, answers on their way or time. All items are in one Surah.
 */

export interface File {
  /** `en-1`: the language and its Reciter. */
  voice: string;
  from: number;
  to: number;
}
export interface Range {
  from: number;
  to: number;
}
/** What the listener remembers when they close the page (`PB-11`). */
export interface Place {
  item: number;
  ayah: number;
  file: File | null;
  at_ms: number;
}

const languageOf = (voice: string): string => voice.split("-")[0] ?? "";
const isIn = ({ from, to }: Range, ayah: number): boolean => from <= ayah && ayah <= to;
const every = ({ from, to }: Range, is: (ayah: number) => boolean): boolean => {
  for (let ayah = from; ayah <= to; ayah++) if (!is(ayah)) return false;
  return true;
};

export class Model {
  readonly #heard: { file: File; from_ms: number; to_ms: number }[] = [];
  /** No voice is left. */
  isLost = false;
  isOver = false;
  #item = 0;
  /** The passage, `0` to `0` for the Bismillah. */
  #passage: Range = { from: 0, to: 0 };
  /** Its files that are over, and those to come; the first of them is being read, or is next. */
  #done: File[] = [];
  /** The languages of this passage. Who is switched on after their turn waits for the next. */
  #present: string[] = [];
  #todo: File[] = [];
  #begins_ms = 0;
  /** `ar 3`: what sounded to its end since the last jump. */
  #sounded = new Set<string>();
  #place: Place | null = null;
  /** Whether the Bismillah comes before Ayah 1 when it goes on there. */
  #withHead = true;
  /** Of which voices the Surah was got before they were withdrawn. */
  #got = new Map<string, boolean>();

  constructor(
    private items: Range[],
    private stack: string[],
    private readonly surah: (voice: string) => SurahAnswer,
    private readonly withdrawn: Set<string>,
    place: Place | null = null,
  ) {
    if (place) this.#comeBackTo(place, true);
    else this.#enterItem(0);
  }

  /** What was heard: whole files by name, others with the piece. */
  get heard(): string[] {
    return this.#heard.map(({ file: { voice, from, to }, from_ms, to_ms }) => {
      const isWhole = from_ms === 0 && to_ms === (to - from + 1) * 1_000 + from;
      return `${voice} ${from}-${to}${isWhole ? "" : `[${from_ms}-${to_ms}]`}`;
    });
  }

  get file(): File | undefined {
    return this.#todo[0];
  }

  // ------------------------------------------------------------ what the PRD says of a passage

  #voices(): string[] {
    return this.stack.filter((voice) => {
      if (!this.#got.has(voice)) this.#got.set(voice, !this.withdrawn.has(voice));
      return this.#got.get(voice);
    });
  }

  /** `PB-20`: grow until no file crosses either end. */
  #whole(range: Range): Range {
    let { from, to } = range;
    for (let isGrowing = true; isGrowing;) {
      isGrowing = false;
      for (const voice of this.#voices()) {
        for (const track of this.surah(voice).tracks) {
          if (track.ayah_to < from || track.ayah_from > to) continue;
          if (track.ayah_from >= from && track.ayah_to <= to) continue;
          from = Math.min(from, track.ayah_from);
          to = Math.max(to, track.ayah_to);
          isGrowing = true;
        }
      }
    }
    return { from, to };
  }

  /** `PB-1`: one language after the other, each with all its files. */
  #files(range: Range): File[] {
    return this.#voices().flatMap((voice): File[] => {
      const { bismillah, tracks } = this.surah(voice);
      if (range.to === 0) return bismillah ? [{ voice, from: 0, to: 0 }] : [];
      return tracks
        .filter((track) => track.ayah_from >= range.from && track.ayah_to <= range.to)
        .map((track) => ({ voice, from: track.ayah_from, to: track.ayah_to }));
    });
  }

  // ------------------------------------------------------------ going from one to the next

  #enter(passage: Range): void {
    this.#passage = passage;
    this.#present = this.#voices().map(languageOf);
    this.#done = [];
    this.#todo = this.#files(passage);
    this.#begins_ms = 0;
  }

  /** `PB-21`: whoever begins with Ayah 1 hears the Bismillah first, if a voice has one. */
  #enterFromStart(passage: Range): void {
    this.#enter(passage.from === 1 ? { from: 0, to: 0 } : passage);
    if (this.#todo.length === 0) this.#enter(passage);
  }

  #enterItem(item: number): void {
    const range = this.items[item];
    this.#sounded.clear();
    if (!range) {
      this.isOver = true;
      this.#todo = [];
      return;
    }
    this.#item = item;
    if (this.#voices().length === 0) this.#lose({ item, ayah: range.from, file: null, at_ms: 0 });
    else this.#enterFromStart(this.#whole({ from: range.from, to: range.from }));
  }

  #goOn(): void {
    const range = this.items[this.#item];
    if (!range) return;
    const isHead = this.#passage.to === 0;
    const ayah = isHead ? range.from : this.#passage.to + 1;
    if (ayah > range.to) this.#enterItem(this.#item + 1);
    else this.#enter(this.#whole({ from: ayah, to: ayah }));
  }

  /** A voice that was withdrawn is noticed when its file does not come (`PB-32`). */
  notice(): void {
    for (let file = this.file; file && this.withdrawn.has(file.voice); file = this.file) {
      this.#got.set(file.voice, false);
      this.#fit(false);
    }
  }

  /** The next file is heard to its end. */
  listen(): void {
    this.notice();
    const file = this.#todo.shift();
    if (!file) return;
    this.#note(file, this.#begins_ms, Number.POSITIVE_INFINITY);
    this.#begins_ms = 0;
    this.#done.push(file);
    every(file, (ayah) => this.#sounded.add(`${languageOf(file.voice)} ${ayah}`) !== null);
    if (this.#todo.length === 0) this.#goOn();
  }

  #note(file: File, from_ms: number, to_ms: number): void {
    const length = (file.to - file.from + 1) * 1_000 + file.from;
    const end = Math.min(length, to_ms);
    if (end <= from_ms) return;
    const last = this.#heard.at(-1);
    const goesOn =
      last?.file.voice === file.voice && last.file.from === file.from && last.to_ms === from_ms;
    if (goesOn) last.to_ms = end;
    else this.#heard.push({ file, from_ms, to_ms: end });
  }

  /** The file that is read breaks off at this point. */
  #breakOff(at_ms: number): void {
    if (this.file) this.#note(this.file, this.#begins_ms, at_ms);
  }

  // ------------------------------------------------------------ what the listener does

  /** Other languages, another order, other Reciters or other items. `at_ms`: null in a pause. */
  change(stack: string[], at_ms: number | null): void {
    this.stack = stack;
    if (this.isOver) return;
    if (this.isLost) return this.#comeBack();
    this.#fit(at_ms !== null, at_ms ?? 0);
  }

  #fit(isReading: boolean, at_ms = 0): void {
    const now = this.file;
    if (!now) return;
    const old = { passage: this.#passage, done: this.#done, todo: this.#todo };
    if (this.#voices().length === 0) {
      this.#breakOff(at_ms);
      const { ayah, file } =
        now.from === 0 ? { ayah: 1, file: null } : { ayah: now.from, file: now };
      // Who stopped in the Bismillah begins with it again.
      const lost = { item: this.#item, ayah, file, at_ms: Math.max(at_ms, this.#begins_ms) };
      return this.#lose(lost, now.from === 0);
    }
    const isHead = old.passage.to === 0;
    // Nothing of the passage was heard yet: then it is simply the one of the new voices.
    // Otherwise it stays what it is, and may only grow.
    const isNowThere = this.#files(old.passage).some(
      (file) => file.voice === now.voice && file.from === now.from && file.to === now.to,
    );
    const range = this.items[this.#item] ?? old.passage;
    const own = Math.min(range.to, Math.max(range.from, old.passage.from));
    const fresh = this.#whole({ from: own, to: own });
    const isUntouched = old.done.length === 0 && !(isReading && isNowThere);
    let { passage } = old;
    if (!isHead) passage = isUntouched ? fresh : this.#whole(old.passage);
    const language = languageOf(now.voice);
    const wasHeard = (of: string, ayah: number): boolean => this.#sounded.has(`${of} ${ayah}`);

    // S65: the passage grew. It goes on only if this language was heard up to here just now.
    const hasGrown = passage.from < old.passage.from || passage.to > old.passage.to;
    const before = { from: passage.from, to: now.from - 1 };
    if (hasGrown && !every(before, (ayah) => wasHeard(language, ayah))) {
      this.#breakOff(at_ms);
      const isHeadHeard = [...this.#sounded].some((what) => what.endsWith(" 0"));
      this.#sounded.clear();
      if (isHeadHeard) this.#enter(fresh);
      else this.#enterFromStart(fresh);
      return;
    }

    // S61: nothing twice, nothing left out.
    const isOver = (file: File): boolean =>
      every(
        file,
        (ayah) =>
          wasHeard(languageOf(file.voice), ayah) ||
          old.done.some(
            (done) => languageOf(done.voice) === languageOf(file.voice) && isIn(done, ayah),
          ),
      );
    const files = this.#files(passage).filter((file) => !isOver(file));
    const isNow = (file: File): boolean =>
      file.voice === now.voice && file.from === now.from && file.to === now.to;
    const at = files.findIndex(isNow);
    this.#passage = passage;
    if (isReading && at >= 0) {
      const tooLate = files
        .slice(0, at)
        .map(({ voice }) => languageOf(voice))
        .filter((of) => !this.#present.includes(of));
      this.#present = this.#voices()
        .map(languageOf)
        .filter((of) => !tooLate.includes(of));
      const others = files.filter((file) => !isNow(file));
      this.#todo = [now, ...others.filter(({ voice }) => !tooLate.includes(languageOf(voice)))];
      return;
    }
    if (isReading) this.#breakOff(at_ms);
    this.#begins_ms = 0;
    this.#present = this.#voices().map(languageOf);
    this.#todo = files;
    if (files.length === 0) this.#goOn();
  }

  // The place is kept while no language is left, and nothing is written over it.
  #lose(place: Place, withHead = true): void {
    this.isLost = true;
    this.#withHead = withHead;
    this.#place = place;
    this.#todo = [];
  }

  #comeBack(): void {
    const place = this.#place;
    if (!place || this.#voices().length === 0) return;
    this.isLost = false;
    this.#comeBackTo(place, this.#withHead);
  }

  /** "Play" while nothing can be played: the voices are asked for once more. */
  tryAgain(): void {
    if (!this.isLost) return;
    this.#got.clear();
    this.#comeBack();
  }

  /** `PB-12`. */
  #comeBackTo(place: Place, withHead: boolean): void {
    this.#sounded.clear();
    this.#item = place.item;
    if (this.#voices().length === 0) return this.#lose(place, withHead);
    const range = this.items[place.item];
    if (!range) return;
    let passage = this.#whole({ from: place.ayah, to: place.ayah });
    // Joined Ayahs that brought this one in are gone: the nearest one of the item.
    const isOfItem = passage.to >= range.from && passage.from <= range.to;
    if (!isOfItem) {
      const other = this.items.findIndex((one) => isIn(one, place.ayah));
      if (other >= 0) return this.#comeBackTo({ ...place, item: other }, withHead);
      const ayah = place.ayah < range.from ? range.from : range.to;
      passage = this.#whole({ from: ayah, to: ayah });
    }
    const files = this.#files(passage);
    const { file } = place;
    const at = files.findIndex(
      (one) => isOfItem && one.voice === file?.voice && isIn(one, place.ayah),
    );
    if (at > 0 || (at === 0 && place.at_ms > 0)) {
      this.#enter(passage);
      this.#done = files.slice(0, at);
      this.#todo = files.slice(at);
      this.#begins_ms = place.at_ms;
    } else if (withHead) this.#enterFromStart(passage);
    else this.#enter(passage);
  }

  /** A source takes a voice back while it is used. */
  withdraw(voice: string, at_ms: number | null): void {
    this.withdrawn.add(voice);
    if (this.file?.voice !== voice) return;
    this.#got.set(voice, false);
    this.#fit(at_ms !== null, at_ms ?? 0);
  }

  /** The page is closed here. */
  leave(at_ms: number | null): Place {
    if (this.isOver) return { item: 0, ayah: this.items[0]?.from ?? 1, file: null, at_ms: 0 };
    if (this.#place && this.isLost) return this.#place;
    this.#breakOff(at_ms ?? 0);
    const { file } = this;
    // The Bismillah is no Ayah: it begins with the head of the Surah again.
    if (!file || file.from === 0) return { item: this.#item, ayah: 1, file: null, at_ms: 0 };
    return { item: this.#item, ayah: file.from, file, at_ms: at_ms ?? 0 };
  }

  go(item: number, ayah: number, at_ms: number | null): void {
    this.#breakOff(at_ms ?? 0);
    this.isOver = false;
    this.#item = item;
    this.#sounded.clear();
    if (this.#voices().length === 0) return this.#lose({ item, ayah, file: null, at_ms: 0 });
    this.#enterFromStart(this.#whole({ from: ayah, to: ayah }));
  }

  next(at_ms: number | null): void {
    const range = this.items[this.#item];
    if (!range || !this.file) return;
    // At the end there is nothing to go to.
    if (this.#passage.to >= range.to && !this.items[this.#item + 1]) return;
    this.#breakOff(at_ms ?? 0);
    this.#sounded.clear();
    this.#goOn();
  }
}
