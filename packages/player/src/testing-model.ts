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
  /** Null if nothing of the passage was heard yet. */
  file: File | null;
  at_ms: number;
  /** The passage it was in (S70). */
  passage: Range | null;
  /** Somebody went there, so that what repeats may be left. */
  isByHand?: boolean;
}
/** `PB-8`, `PB-29`: the passage or a range, and how many rounds there are with this one. */
export interface Rounds {
  range: Range | null;
  times: number;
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
  /** Where to begin as soon as there is a voice. */
  #aim: Place | null = null;
  #rounds: (Rounds & { left: number }) | null = null;
  /** Of which voices the Surah was got before they were withdrawn. */
  #got = new Map<string, boolean>();

  constructor(
    private items: Range[],
    private stack: string[],
    private readonly surah: (voice: string) => SurahAnswer,
    private readonly withdrawn: Set<string>,
    place: Place | null = null,
  ) {
    if (place) this.#beginAt(place);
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
    return this.isLost ? undefined : this.#todo[0];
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

  /** The passages of the item, as they are with these voices. */
  #passages(): Range[] {
    const range = this.items[this.#item];
    const found: Range[] = [];
    if (range)
      for (let ayah = range.from; ayah <= range.to; ayah = (found.at(-1)?.to ?? ayah) + 1)
        found.push(this.#whole({ from: ayah, to: ayah }));
    return found;
  }

  /** The one with this Ayah. The item is never left for it (S45): then it is the nearest. */
  #passageAt(ayah: number): Range {
    const all = this.#passages();
    return all.find(({ to }) => to >= ayah) ?? all.at(-1) ?? { from: ayah, to: ayah };
  }

  /** The passages that a range takes in. */
  #ends(range: Range): Range | null {
    const inside = this.#passages().filter(({ from, to }) => to >= range.from && from <= range.to);
    const [first] = inside;
    const last = inside.at(-1);
    return first && last ? { from: first.from, to: last.to } : null;
  }

  // ------------------------------------------------------------ going from one to the next

  #enter(passage: Range): void {
    this.#aim = null;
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
    if (item !== this.#item && this.#rounds?.range) this.#rounds = null;
    this.#beginAt({ item, ayah: range.from, file: null, at_ms: 0, passage: null });
  }

  #following(): void {
    const range = this.items[this.#item];
    if (!range) return;
    const isHead = this.#passage.to === 0;
    const ayah = isHead ? range.from : this.#passage.to + 1;
    if (ayah > range.to) this.#enterItem(this.#item + 1);
    else this.#enter(this.#whole({ from: ayah, to: ayah }));
  }

  /** The passage was heard. It, or the range that ends with it, may have rounds left. */
  #goOn(): void {
    const rounds = this.#rounds;
    const ends = rounds?.range && this.#ends(rounds.range);
    const isRound = this.#passage.to > 0 && (!rounds?.range || this.#passage.to >= (ends?.to ?? 0));
    if (rounds && isRound) {
      rounds.left -= 1;
      if (rounds.left > 0) {
        this.#sounded.clear();
        return this.#enter(ends ? this.#passageAt(ends.from) : this.#passage);
      }
      this.#rounds = null;
    }
    this.#following();
  }

  /** From the first Ayah of a passage: something of it was not heard. */
  #startAgain(passage: Range): void {
    const isHeadHeard = [...this.#sounded].some((what) => what.endsWith(" 0"));
    this.#sounded.clear();
    if (isHeadHeard) this.#enter(passage);
    else this.#enterFromStart(passage);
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
    if (!this.file) return;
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

  /** False if there is nothing that could repeat. */
  repeat({ range, times }: Rounds, at_ms: number | null): boolean {
    if (range && this.isLost) return false;
    const ends = range && this.#ends(range);
    if (range && !ends) return false;
    this.#rounds = { range, times, left: times };
    if (ends && (this.#passage.to < ends.from || this.#passage.from > ends.to)) {
      this.#breakOff(at_ms ?? 0);
      this.#sounded.clear();
      this.#enter(this.#passageAt(ends.from));
    }
    return true;
  }

  /** Somebody goes to another place: a passage counts anew there, and a range may be left (S58). */
  #arriveByHand(passage: Range): void {
    if (!this.#rounds) return;
    const { range, times } = this.#rounds;
    const ends = range && this.#ends(range);
    if (!range) this.#rounds.left = times;
    else if (!ends || passage.to < ends.from || passage.from > ends.to) this.#rounds = null;
  }

  #fit(isReading: boolean, at_ms = 0): void {
    const now = this.file;
    if (!now) return;
    const old = { passage: this.#passage, done: this.#done, todo: this.#todo };
    // No voice is left: the place stays as it is, with what was heard of the passage.
    if (this.#voices().length === 0) {
      this.#breakOff(at_ms);
      this.#begins_ms = Math.max(at_ms, this.#begins_ms);
      this.isLost = true;
      return;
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
      return this.#startAgain(fresh);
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

  /** There is a voice again (S70). */
  #comeBack(): void {
    if (this.#voices().length === 0) return;
    this.isLost = false;
    if (this.#aim) return this.#beginAt(this.#aim);
    const [now] = this.#todo;
    const { from, to } = this.#passage;
    const passage = this.#passageAt(from);
    const isSame = passage.from === from && passage.to === to;
    const hasFile = this.#files(passage).some(
      (file) => file.voice === now?.voice && file.from === now.from,
    );
    if (to === 0 || (isSame && hasFile)) this.#fit(this.#begins_ms > 0, this.#begins_ms);
    else this.#startAgain(passage);
  }

  /** "Play" while nothing can be played: the voices are asked for once more. */
  tryAgain(): void {
    if (!this.isLost) return;
    this.#got.clear();
    this.#comeBack();
  }

  /** `PB-12`, S70: in the middle only if it is the very same passage and file. */
  #beginAt(place: Place): void {
    this.#sounded.clear();
    this.#item = place.item;
    this.isLost = this.#voices().length === 0;
    this.#aim = place;
    this.#todo = [];
    this.#done = [];
    if (this.isLost) return;
    const { file, at_ms } = place;
    const passage = this.#passageAt(place.passage?.from ?? place.ayah);
    if (file && passage.from === place.passage?.from && passage.to === place.passage.to) {
      const files = this.#files(passage);
      const at = files.findIndex((one) => one.voice === file.voice && one.from === file.from);
      if (at >= 0) {
        this.#enter(passage);
        this.#done = files.slice(0, at);
        this.#todo = files.slice(at);
        this.#begins_ms = at_ms;
        return;
      }
    }
    if (place.isByHand) this.#arriveByHand(passage);
    this.#enterFromStart(passage);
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
    const item = this.#item;
    const ayah = this.items[item]?.from ?? 1;
    if (this.#aim) return { ...this.#aim, isByHand: false };
    if (!this.isLost) this.#breakOff(at_ms ?? 0);
    const [file] = this.#todo;
    const passage = this.#passage;
    // The Bismillah is no Ayah: it begins with the head of the Surah again.
    if (!file || passage.to === 0) return { item, ayah, file: null, at_ms: 0, passage: null };
    const begins_ms = Math.max(at_ms ?? 0, this.#begins_ms);
    // A place in the middle says that all before it was heard. If that is not so, it is the start.
    const turnOf = ({ voice }: File): number =>
      this.stack.findIndex((of) => languageOf(of) === languageOf(voice));
    const isInOrder = this.#todo.every(
      (other) => turnOf(other) >= turnOf(file) || turnOf(other) < 0,
    );
    const isUntouched = this.#done.length === 0 && begins_ms === 0;
    if (isUntouched || !isInOrder)
      return { item, ayah: passage.from, file: null, at_ms: 0, passage };
    return { item, ayah: file.from, file, at_ms: begins_ms, passage };
  }

  go(item: number, ayah: number, at_ms: number | null): void {
    this.#breakOff(at_ms ?? 0);
    if (item !== this.#item && this.#rounds?.range) this.#rounds = null;
    this.#beginAt({ item, ayah, file: null, at_ms: 0, passage: null, isByHand: true });
  }

  next(at_ms: number | null): void {
    const range = this.items[this.#item];
    if (!range || !this.file) return;
    // At the end there is nothing to go to.
    if (this.#passage.to >= range.to && !this.items[this.#item + 1]) return;
    this.#breakOff(at_ms ?? 0);
    this.#sounded.clear();
    this.#following();
    this.#arriveByHand(this.#passage);
  }
}
