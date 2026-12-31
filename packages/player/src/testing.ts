import { ARABIC, ayahsOf, hasBismillah } from "./check";
import type { SurahAnswer, Track } from "./contracts";
import type { AudioOutput } from "./output";
import type { OutputCommand, Report } from "./state";

type Held =
  | { kind: "file"; n: number; url: string; at_ms: number; length_ms: number }
  | { kind: "silence"; n: number; at_ms: number; length_ms: number };

/** What somebody heard: a piece of a file, or a silence. */
export type Heard =
  | { url: string; from_ms: number; to_ms: number; gain: number | null }
  | { silence_ms: number };

/** An output without a sound, whose clock is moved by hand. It writes down what is heard. */
export class FakeOutput implements AudioOutput {
  readonly can_set_volume: boolean;
  readonly heard: Heard[] = [];
  readonly commands: OutputCommand[] = [];
  /** Addresses that do not load. */
  readonly broken = new Set<string>();
  /** No file loads any more. */
  offline = false;
  now_ms = 0;
  #held: Held | null = null;
  #playing = false;
  #gain: number | null = null;
  #report: (report: Report) => void = () => {};

  constructor({ can_set_volume = true }: { can_set_volume?: boolean } = {}) {
    this.can_set_volume = can_set_volume;
  }

  listen(report: (report: Report) => void): void {
    this.#report = report;
  }

  /** The address of the file that sounds at this moment. */
  get sounding(): string | null {
    return this.#playing && this.#held?.kind === "file" ? this.#held.url : null;
  }

  readonly foretold: { url: string; was_prepared: boolean }[] = [];
  /** The address that is to be fetched ahead, until the next file is loaded. */
  prepared: string | null = null;

  /** How many files were heard to their end. */
  ended = 0;

  /** How long until what is in place is over. */
  get left_ms(): number {
    return this.#held ? this.#held.length_ms - this.#held.at_ms : 0;
  }

  /** The file in place, how far it is, and whether it plays. */
  get file(): { url: string; at_ms: number; plays: boolean } | null {
    if (this.#held?.kind !== "file") return null;
    return { url: this.#held.url, at_ms: this.#held.at_ms, plays: this.#playing };
  }

  /** The number of what plays at this moment, a file or a silence. */
  get busy_with(): number | null {
    return this.#playing && this.#held ? this.#held.n : null;
  }

  do(command: OutputCommand): void {
    this.commands.push(command);
    switch (command.type) {
      case "load": {
        const { n, url, offset_ms: at_ms, duration_ms: length_ms, gain } = command;
        this.#held = { kind: "file", n, url, at_ms, length_ms };
        this.#gain = gain;
        this.#playing = false;
        // How well it was foretold, for whoever wants to know.
        this.foretold.push({ url, was_prepared: this.prepared === url });
        this.prepared = null;
        return;
      }
      case "silence":
        this.#held = { kind: "silence", n: command.n, at_ms: 0, length_ms: command.ms };
        this.#playing = false;
        return;
      case "play":
        this.#playing = this.#held !== null;
        return;
      case "pause":
        this.#playing = false;
        return;
      case "stop":
        this.prepared = null;
        this.#held = null;
        this.#playing = false;
        return;
      case "gain":
        this.#gain = command.gain;
        return;
      case "prepare":
        this.prepared = command.url;
        return;
    }
  }

  /** The system stops the sound, as with a call. */
  interrupt(): void {
    this.#playing = false;
    this.#report({ type: "interrupted", n: this.#held?.n ?? null });
  }

  /** The file does not come fast enough. The next time that goes by ends it. */
  wait(): void {
    if (this.#playing && this.#held?.kind === "file")
      this.#report({ type: "waiting", n: this.#held.n });
  }

  /** Lets time go by. A report comes each quarter of a second and at the end of a file. */
  advance(ms: number): void {
    let left = ms;
    // Files of no length cannot be, but a player that runs in circles without time could.
    for (let turns = 0; ; turns++) {
      if (turns > 1_000_000) throw new Error("the player runs in circles");
      const held = this.#held;
      if (!held || !this.#playing) break;
      if (held.kind === "file" && (this.offline || this.broken.has(held.url))) {
        this.#playing = false;
        this.#report({ type: "failed", n: held.n });
        continue;
      }
      const passed = Math.min(left, held.length_ms - held.at_ms, 250);
      if (passed > 0) this.#write(held, passed);
      held.at_ms += passed;
      left -= passed;
      this.now_ms += passed;
      const { n, at_ms: offset_ms } = held;
      if (held.at_ms >= held.length_ms) {
        this.#held = null;
        this.#playing = false;
        if (held.kind === "file") this.ended += 1;
        this.#report({ type: "ended", n });
      } else if (left <= 0) {
        if (held.kind === "file" && passed > 0) this.#report({ type: "time", n, offset_ms });
        break;
      } else if (held.kind === "file") this.#report({ type: "time", n, offset_ms });
    }
    this.now_ms += left;
  }

  #write(held: Held, passed: number): void {
    const last = this.heard.at(-1);
    if (held.kind === "silence") {
      if (last && "silence_ms" in last && held.at_ms > 0) last.silence_ms += passed;
      else this.heard.push({ silence_ms: passed });
    } else if (last && "url" in last && last.url === held.url && last.to_ms === held.at_ms) {
      last.to_ms += passed;
    } else {
      const { url, at_ms: from_ms } = held;
      this.heard.push({ url, from_ms, to_ms: from_ms + passed, gain: this.#gain });
    }
  }
}

/**
 * An answer of the API, Ayah by Ayah except for what is `joined`. An address names what is in
 * the file: `slug/surah/from-to`.
 */
export function fakeAnswer({
  surah,
  language,
  slug,
  joined = [],
  bismillah = hasBismillah(surah),
  version = "1",
  release = "a",
  loudness_lufs = -20,
  duration_ms = (from, to) => (to - from + 1) * 1_000 + from,
}: {
  surah: number;
  language: string;
  slug: string;
  joined?: { from: number; to: number }[];
  bismillah?: boolean;
  /** The text version that was read, and the state of the files. */
  version?: string;
  release?: string;
  loudness_lufs?: number;
  duration_ms?: (from: number, to: number) => number;
}): SurahAnswer {
  const text = (from: number): Track["text"] =>
    language === ARABIC
      ? null
      : { runs: [{ k: "text", s: `${language} ${surah}:${from}` }], notes: [] };
  const track = (from: number, to: number): Track => ({
    ayah_from: from,
    ayah_to: to,
    duration_ms: duration_ms(from, to),
    loudness_lufs,
    true_peak_db: -1,
    url: `${slug}/${surah}/${from}-${to}?${version}${release}`,
    text: text(from),
  });
  const tracks: Track[] = [];
  for (let ayah = 1; ayah <= ayahsOf(surah); ayah = (tracks.at(-1)?.ayah_to ?? ayah) + 1)
    tracks.push(track(ayah, joined.find(({ from }) => from === ayah)?.to ?? ayah));
  return {
    reciter: {
      slug,
      name: slug,
      language,
      style: null,
      translator: language === ARABIC ? null : `translator of ${slug}`,
      edition: null,
      publisher: null,
      credit: null,
      reads_added: true,
    },
    surah,
    text_version: language === ARABIC ? null : { id: version, version, sha256: version },
    version: version + release,
    bismillah: bismillah ? track(0, 0) : null,
    tracks,
  };
}
