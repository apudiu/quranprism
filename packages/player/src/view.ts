import type { Reciter, Track } from "./contracts";
import type { Missing, Repeat, State, Trouble } from "./state";
import { slotsOf } from "./surah";

/** What a page shows. Data only: the words are the page's. */
export interface View {
  /**
   * `waiting`: something does not come and is tried again; `stuck`: the listener has to say how
   * to go on. Both are in `trouble`.
   */
  status: "empty" | "loading" | "playing" | "paused" | "waiting" | "stuck" | "finished";
  /** Whether the button shows "pause". */
  playing: boolean;
  /** Whether a file sounds: not in a pause between two, and not while one does not come. */
  heard: boolean;
  item: number;
  surah: number | null;
  /** 0 to 0 is the Bismillah. */
  passage: { from: number; to: number } | null;
  /** The passage in each language that is heard, with the words of the files (`PB-24`). */
  lines: { reciter: Reciter; tracks: Track[] }[];
  /** What is being read, or comes after the pause. Always one of the tracks in `lines`. */
  reading: { reciter: Reciter; track: Track } | null;
  /** The two bars (`PB-5`). */
  surah_ms: { at: number; length: number } | null;
  file_ms: { at: number; length: number } | null;
  /** Set if joined Ayahs make the part longer than what was asked for (`PB-20`, S45). */
  extended: { asked: { from: number; to: number }; heard: { from: number; to: number } } | null;
  /** The languages that are not heard in this Surah (`PB-32`). */
  missing: { language: string; reciter: string | null; why: Missing }[];
  trouble: Trouble | null;
  repeat: Repeat;
  sleep: State["sleep"];
  volume: number;
  can_set_volume: boolean;
}

export function look(state: State): View {
  const { setup, here, plan, passage, queue, at, offset_ms, doing, playing, trouble } = state;
  const part = state.parts[state.part];
  const slots = setup && here ? slotsOf(setup, here) : [];
  const lines = slots.flatMap(({ slot }) =>
    slot?.state === "ready" && passage
      ? [
          {
            reciter: slot.answer.reciter,
            tracks: slot.voice.files
              .slice(passage.from, passage.to + 1)
              .filter((track) => track !== undefined),
          },
        ]
      : [],
  );
  const current = queue[at];
  // Only what is in the lines: nobody hears other words than those on the page (`REC-15`).
  const line = lines.find(({ tracks }) => current && tracks.includes(current.track));
  const reading =
    line && current && doing.kind !== "finished"
      ? { reciter: line.reciter, track: current.track }
      : null;

  return {
    status: statusOf(state),
    playing,
    heard: playing && doing.kind === "sound" && doing.started,
    item: part?.item ?? 0,
    surah: part?.surah ?? null,
    passage,
    lines,
    reading,
    surah_ms: plan && { at: elapsed(state), length: plan.length_ms },
    file_ms: reading && { at: offset_ms, length: reading.track.duration_ms },
    extended: extended(state),
    missing: slots.flatMap(({ language, reciter, slot }) =>
      slot?.state === "missing" ? [{ language, reciter, why: slot.why }] : [],
    ),
    trouble,
    repeat: state.repeat,
    sleep: state.sleep,
    volume: state.volume,
    can_set_volume: state.can_set_volume,
  };
}

function statusOf({ doing, trouble, playing }: State): View["status"] {
  if (doing.kind === "nothing") return "empty";
  if (doing.kind === "finished" || doing.kind === "stuck") return doing.kind;
  if (trouble) return "waiting";
  if (doing.kind === "answers") return "loading";
  if (!playing) return "paused";
  return doing.kind === "sound" && !doing.started ? "loading" : "playing";
}

/** The place on the long bar. */
function elapsed({ plan, queue, at, offset_ms, doing }: State): number {
  const current = queue[at];
  if (doing.kind === "finished") return plan?.length_ms ?? 0;
  const passage = plan?.passages.findLast(({ from }) => current && from <= current.from);
  if (!plan || !passage || !current) return 0;
  let ms = passage.start_ms;
  let before: string | null = null;
  for (const sound of passage.sounds) {
    if (before !== null && before !== sound.language) ms += plan.pauses.pause_language_ms;
    if (sound.language === current.language && sound.from === current.from) return ms + offset_ms;
    ms += sound.track.duration_ms;
    before = sound.language;
  }
  return passage.start_ms;
}

function extended({ parts, part, plan }: State): View["extended"] {
  const asked = parts[part];
  const first = plan?.passages.find(({ from }) => from > 0);
  const last = plan?.passages.at(-1);
  if (!asked || !first || !last || (first.from === asked.from && last.to === asked.to)) return null;
  return {
    asked: { from: asked.from, to: asked.to },
    heard: { from: first.from, to: last.to },
  };
}
