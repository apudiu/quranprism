import { readVolume } from "./check";
import type { Position, Setup, SurahAnswer } from "./contracts";
import type { Part, Plan, Sound, Voice } from "./plan";

/** What happens to the player: from the page, from the API and from the output. */
export type Event = PageEvent | AnswerEvent | Report;

export type PageEvent =
  /** Something else is played from now on. It is loaded, and starts with `play`. */
  | { type: "open"; setup: Setup; position?: Position | null }
  /** The same setup, changed: languages, order, Reciters, mix, pauses, items. */
  | { type: "setup"; setup: Setup }
  | { type: "volume"; volume: number }
  | { type: "play" }
  | { type: "pause" }
  | { type: "next" }
  | { type: "previous" }
  | { type: "go"; item: number; surah: number; ayah: number }
  /** The long bar, over the Surah that is playing (S8), and the short one, inside the file. */
  | { type: "seek_surah"; ms: number }
  | { type: "seek_file"; ms: number }
  | { type: "repeat"; repeat: RepeatChoice }
  | { type: "sleep"; sleep: { minutes: number } | "surah" | null }
  /** The answers to a trouble. */
  | { type: "retry" }
  | { type: "skip" }
  /** After another version of the text turned up: everything of this Surah from its start. */
  | { type: "anew" }
  /** The browser says that the network is back. */
  | { type: "online" };

export type NoAnswer =
  /** Nobody knows: it is tried again. */
  | "network"
  /** 404: this Reciter's Surah is not offered any more. */
  | "withdrawn"
  /** 451. */
  | "blocked"
  /** The API has closed the text (S50). */
  | "text";

export type AnswerEvent =
  | { type: "answer"; n: number; answer: SurahAnswer }
  | { type: "no_answer"; n: number; why: NoAnswer };

/** What the output reports, each time with the number of the command it speaks of. */
export type Report =
  | { type: "time"; n: number; offset_ms: number }
  | { type: "ended"; n: number }
  | { type: "failed"; n: number }
  /** The sound stands still because the file does not come fast enough. The next `time` ends it. */
  | { type: "waiting"; n: number }
  /**
   * The system or the browser stopped the sound: a call, headphones, no tap yet. Null if that
   * happened while nothing was in place, such as between `stop` and the answers.
   */
  | { type: "interrupted"; n: number | null };

/** What the output is told. It holds one sound or one silence; the next takes its place. */
export type OutputCommand =
  /** Puts a file in place, at rest. `gain` is null where the volume cannot be set. */
  | {
      type: "load";
      n: number;
      url: string;
      offset_ms: number;
      duration_ms: number;
      gain: number | null;
    }
  /** Puts a silence in place, at rest. It ends like a file. */
  | { type: "silence"; n: number; ms: number }
  /** Plays what is in place. With nothing in place: use the tap to be allowed to later. */
  | { type: "play" }
  | { type: "pause" }
  /** For the file in place. */
  | { type: "gain"; gain: number }
  /** This file probably comes next and may be fetched. */
  | { type: "prepare"; url: string }
  /** Nothing is in place any more. More is to come, unless `pause` was or is said. */
  | { type: "stop" };

export interface AskCommand {
  type: "ask";
  n: number;
  surah: number;
  language: string;
  reciter: string;
}

export interface WriteCommand {
  type: "write";
  position: Position;
}

export type Command = OutputCommand | AskCommand | WriteCommand;

/** `times` from 1 to 99, or null until it is turned off. */
export type RepeatChoice =
  | { mode: "off" }
  | { mode: "all" }
  | { mode: "passage"; times: number | null }
  | { mode: "range"; from: number; to: number; times: number | null };

/** `left` counts the time that is playing. */
export type Repeat = RepeatChoice & { left: number | null };

/** Why a language is not heard in this Surah (`PB-32`). */
export type Missing =
  | Exclude<NoAnswer, "network">
  /** The answer does not cover the Surah once and in order. */
  | "unsound"
  | "other_version"
  | "no_reciter"
  /** Left out by the listener, because no answer came. */
  | "skipped";

/** One Reciter's Surah, as far as it is known. */
export type Slot =
  | { state: "asked"; n: number }
  | { state: "unanswered" }
  | { state: "ready"; answer: SurahAnswer; voice: Voice }
  /** With a number, a language that was `skipped` is asked for again while the others go on. */
  | { state: "missing"; why: Missing; n?: number };

/** The answers for a Surah, kept until the player leaves it. The key is language and slug. */
export interface Surah {
  surah: number;
  slots: Record<string, Slot>;
}

/** Why nothing is heard (`PB-31`). If it is `stuck`, only the listener can go on. */
export interface Trouble {
  kind: "file" | "network" | "nothing_to_play";
  stuck: boolean;
  surah: number;
  /** Null if it is not about one file. */
  language: string | null;
  from: number | null;
  to: number | null;
}

/** What the output is busy with, or what is waited for. */
export type Doing =
  | { kind: "nothing" }
  | { kind: "finished" }
  /** `started` is false until the output reports a time. */
  | { kind: "sound"; n: number; started: boolean }
  /** After it, the sound in `queue[at]` or the answers that are still missing. */
  | { kind: "silence"; n: number; then: "sound" | "answers" }
  | { kind: "answers" }
  /** The Surah is asked for again, because a file does not load. */
  | { kind: "asking_again"; n: number }
  | { kind: "stuck" };

/** Where to begin as soon as the answers are there. */
export interface Target {
  ayah: number | "first" | "last";
  /** The file that the offset is good for (`PB-12`). Null: the passage from its start. */
  language: string | null;
  reciter: string | null;
  offset_ms: number;
  /** The passage that the file was in (S70). */
  passage: { from: number; to: number } | null;
  pause_ms: number;
  /** Whoever begins with Ayah 1 hears the Bismillah before it (`PB-21`). */
  head: boolean;
}

/** How often something was tried since a sound last came along. */
export interface Effort {
  from_ms: number;
  file: number;
  network: number;
  asked_again: boolean;
}

export interface State {
  setup: Setup | null;
  parts: Part[];
  part: number;
  here: Surah | null;
  ahead: Surah | null;
  /**
   * The part as it is planned from the answers. Null until they are there, and while no language
   * is left: `passage` and what follows it then keep the place and what was heard of it.
   */
  plan: Plan | null;
  /** The passage that is playing. While it plays it may grow, but never shrinks. */
  passage: { from: number; to: number } | null;
  /** Its files. What stands before `at` was heard, the rest is to come. */
  queue: Sound[];
  at: number;
  /**
   * The languages of this passage, also one of which nothing is left to hear. One that was
   * switched on after its turn is not among them: it begins with the next passage (S61).
   */
  languages: string[];
  /**
   * The Ayahs that really sounded in each language since the last jump, so that nothing is heard
   * twice or left out when the languages change. 0 is the Bismillah.
   */
  heard: Record<string, { from: number; to: number }[]>;
  offset_ms: number;
  target: Target | null;
  doing: Doing;
  /** What the listener wants, also while nothing is heard. */
  playing: boolean;
  trouble: Trouble | null;
  effort: Effort;
  repeat: Repeat;
  sleep: { until_ms: number } | "surah" | null;
  /** The Ayah that the end of the time broke into, if its passage had to start again. */
  awake_to: number;
  volume: number;
  can_set_volume: boolean;
  /** The last number that was given out. */
  n: number;
  prepared: string | null;
  written_ms: number;
}

export const EFFORT: Effort = { from_ms: 0, file: 0, network: 0, asked_again: false };

export const initial = (device: { volume: number; can_set_volume: boolean }): State => ({
  setup: null,
  parts: [],
  part: 0,
  here: null,
  ahead: null,
  plan: null,
  passage: null,
  queue: [],
  at: 0,
  languages: [],
  heard: {},
  offset_ms: 0,
  target: null,
  doing: { kind: "nothing" },
  playing: false,
  trouble: null,
  effort: EFFORT,
  repeat: { mode: "off", left: null },
  sleep: null,
  awake_to: 0,
  can_set_volume: device.can_set_volume,
  volume: readVolume(device.volume),
  n: 0,
  prepared: null,
  written_ms: 0,
});
