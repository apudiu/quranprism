import { ayahsOf } from "./check";
import type { Setup, SurahAnswer, Track } from "./contracts";

/** What an item has in one Surah. The player works on one part at a time. */
export interface Part {
  item: number;
  surah: number;
  from: number;
  to: number;
}

/** A language that can be heard in this Surah. */
export interface Voice {
  language: string;
  reciter: string;
  /** Each file at the Ayah it begins with, the Bismillah at 0. */
  files: (Track | undefined)[];
}

export function voiceOf(language: string, answer: SurahAnswer): Voice {
  const files: Voice["files"] = [answer.bismillah ?? undefined];
  for (const track of answer.tracks) files[track.ayah_from] = track;
  return { language, reciter: answer.reciter.slug, files };
}

/** One file in its place. The Bismillah before a Surah is Ayah 0. */
export interface Sound {
  language: string;
  reciter: string;
  from: number;
  to: number;
  track: Track;
}

export interface Passage {
  from: number;
  to: number;
  sounds: Sound[];
  /** Where it begins on the long bar (`PB-5`), and how long it is with the pauses inside it. */
  start_ms: number;
  length_ms: number;
}

type Pauses = Pick<Setup, "pause_language_ms" | "pause_passage_ms">;

export interface Plan {
  passages: Passage[];
  length_ms: number;
  /** The pauses that are counted in it. */
  pauses: Pauses;
}

export function partsOf(setup: Setup): Part[] {
  const parts: Part[] = [];
  setup.items.forEach((range, item) => {
    for (let surah = range.surah_from; surah <= range.surah_to; surah++) {
      parts.push({
        item,
        surah,
        from: surah === range.surah_from ? range.ayah_from : 1,
        to: surah === range.surah_to ? range.ayah_to : ayahsOf(surah),
      });
    }
  });
  return parts;
}

/** The silence between two files of one passage (`PB-22`): only where the language changes. */
export const pauseBetween = (before: Sound | undefined, after: Sound, pauses: Pauses): number =>
  before && before.language !== after.language ? pauses.pause_language_ms : 0;

/**
 * Every file from one Ayah to another: a whole language, then the next one (`PB-1`, `PB-20`).
 * No file may cross either end.
 */
export function soundsIn(voices: Voice[], from: number, to: number): Sound[] {
  const sounds: Sound[] = [];
  for (const { language, reciter, files } of voices) {
    for (let ayah = from; ayah <= to; ayah++) {
      const track = files[ayah];
      if (track)
        sounds.push({ language, reciter, from: ayah, to: ayah === 0 ? 0 : track.ayah_to, track });
    }
  }
  return sounds;
}

/** The run of Ayahs around another one that no file crosses. */
export function whole(voices: Voice[], from: number, to: number): { from: number; to: number } {
  for (const { files } of voices) {
    for (const [ayah, track] of files.entries()) {
      if (!track || ayah === 0 || ayah > to || track.ayah_to < from) continue;
      // One language may reach further than those before it, so all are asked again.
      if (ayah < from || track.ayah_to > to)
        return whole(voices, Math.min(from, ayah), Math.max(to, track.ayah_to));
    }
  }
  return { from, to };
}

/**
 * The passages of a part: the smallest runs of Ayahs that no file crosses (`PB-20`). The first
 * and the last are whole even if the part begins or ends inside them. The Bismillah is a
 * passage of its own before Ayah 1 (`PB-21`).
 */
export function planOf(voices: Voice[], part: Part, pauses: Pauses): Plan {
  // A passage ends where a file of every language ends.
  const ends = new Array<number>(ayahsOf(part.surah) + 1).fill(0);
  for (const { files } of voices) {
    files.forEach((track, ayah) => {
      if (track && ayah > 0) ends[track.ayah_to] = (ends[track.ayah_to] ?? 0) + 1;
    });
  }
  const runs: { from: number; to: number }[] = [];
  let from = 1;
  for (let ayah = 1; ayah < ends.length && from <= part.to; ayah++) {
    if (ends[ayah] !== voices.length) continue;
    if (ayah >= part.from) runs.push({ from, to: ayah });
    from = ayah + 1;
  }
  if (runs[0]?.from === 1) runs.unshift({ from: 0, to: 0 });

  const passages: Passage[] = [];
  let start_ms = 0;
  for (const run of runs) {
    const sounds = soundsIn(voices, run.from, run.to);
    if (sounds.length === 0) continue; // No language has a Bismillah of its own here.
    let length_ms = 0;
    sounds.forEach((sound, at) => {
      length_ms += pauseBetween(sounds[at - 1], sound, pauses) + sound.track.duration_ms;
    });
    passages.push({ ...run, sounds, start_ms, length_ms });
    start_ms += length_ms + pauses.pause_passage_ms;
  }
  const { pause_language_ms, pause_passage_ms } = pauses;
  return {
    passages,
    length_ms: Math.max(0, start_ms - pause_passage_ms),
    pauses: { pause_language_ms, pause_passage_ms },
  };
}
