// Test sounds: tones made by ffmpeg when they are needed, never speech, and none is kept.
import { join } from "node:path";

import { openFolder } from "./guard";

/** Each file has a pitch of its own, which rises by this much from its start to its end. */
export const RISE_HZ = 50;
const LOWEST_HZ = 400;
const STEP_HZ = 130;
export const PITCHES = 24;
const LOUD = 0.25;

export const pitchHz = (pitch: number): number => LOWEST_HZ + STEP_HZ * pitch;

export interface Sound {
  ms: number;
  kbps?: number;
  /** Further than usual, for an ear and not for `tonesIn`. */
  rise_hz?: number;
}

export interface Tones {
  /** An MP3 of this length. The same one comes from memory. */
  tone: (pitch: number, sound: Sound) => Promise<Uint8Array>;
  /** Is there as long as the run. */
  folder: string;
  close: () => Promise<void>;
}

export async function makeTones(): Promise<Tones> {
  const { folder, close } = await openFolder("tones");
  const made = new Map<string, Promise<Uint8Array>>();

  async function make(
    pitch: number,
    { ms, kbps = 64, rise_hz = RISE_HZ }: Sound,
  ): Promise<Uint8Array> {
    const seconds = ms / 1_000;
    const wave = `${LOUD}*sin(2*PI*(${pitchHz(pitch)}*t+${rise_hz / 2 / seconds}*t*t))`;
    const path = join(folder, `${pitch}-${ms}-${kbps}-${rise_hz}.mp3`);
    const run = Bun.spawn(
      ["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "lavfi"].concat(
        ["-i", `aevalsrc='${wave}':s=44100:d=${seconds}`, "-c:a", "libmp3lame", "-b:a", `${kbps}k`],
        path,
      ),
      { stderr: "pipe" },
    );
    if ((await run.exited) !== 0) throw new Error(await new Response(run.stderr).text());
    return Bun.file(path).bytes();
  }
  return {
    folder,
    tone(pitch, sound) {
      const key = `${pitch} ${JSON.stringify(sound)}`;
      const tone = made.get(key) ?? make(pitch, sound);
      made.set(key, tone);
      return tone;
    },
    close,
  };
}

/** A piece of a tone that was heard. */
export interface HeardTone {
  pitch: number;
  /** In the recording. */
  at_ms: number;
  length_ms: number;
  /** Which part of its file: 0 is the start, 1 the end. Good to about 0.1. */
  from: number;
  to: number;
  /** 1 is as loud as the file. */
  gain: number;
  /** The same for its first moment. */
  gain_at_first: number;
}

const WINDOW_S = 0.04;
const HOP_S = 0.01;
const BIN_HZ = 25;
/** What a window sees of a tone whose pitch rises, and that a browser spreads over two speakers. */
const SEEN = 0.91;
/** Quieter than this is silence. */
const QUIET = 0.008;
/** A tone rises by less from one window to the next. More is a jump inside its file. */
const JUMP_HZ = 8;
/** A hole that a busy machine leaves does not make two sounds of one. */
const SAME_WITHIN_MS = 200;

/** Finds the tones in a recording, in the order in which they began. */
export function tonesIn(samples: Float32Array, rate: number): HeardTone[] {
  const size = Math.round(WINDOW_S * rate);
  const hop = Math.round(HOP_S * rate);
  const bins = Math.ceil((pitchHz(PITCHES) - LOWEST_HZ) / BIN_HZ) + 4;
  const first = LOWEST_HZ - 2 * BIN_HZ;
  // A sine and a cosine for each bin, with a soft start and end.
  const waves = Array.from({ length: bins }, (_, bin) => {
    const turn = (2 * Math.PI * (first + bin * BIN_HZ)) / rate;
    const soft = (i: number): number => (1 - Math.cos((2 * Math.PI * i) / size)) / size;
    return {
      sine: Float32Array.from({ length: size }, (_, i) => soft(i) * 2 * Math.sin(turn * i)),
      cosine: Float32Array.from({ length: size }, (_, i) => soft(i) * 2 * Math.cos(turn * i)),
    };
  });

  interface Run {
    pitch: number;
    begins: number;
    ends: number;
    points: { hz: number; level: number }[];
  }
  const runs: Run[] = [];
  const power = new Float64Array(bins);
  for (let at = 0; at + size <= samples.length; at += hop) {
    let peak = 0;
    for (let i = 0; i < size; i += 4) peak = Math.max(peak, Math.abs(samples[at + i] ?? 0));
    if (peak < QUIET) continue;
    waves.forEach(({ sine, cosine }, bin) => {
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i++) {
        const sample = samples[at + i] as number;
        a += sample * (sine[i] as number);
        b += sample * (cosine[i] as number);
      }
      power[bin] = Math.hypot(a, b) / SEEN;
    });
    const loudest = Math.max(...power);
    if (loudest < QUIET) continue;
    for (let bin = 1; bin < bins - 1; bin++) {
      const [left, middle, right] = [power[bin - 1], power[bin], power[bin + 1]] as [
        number,
        number,
        number,
      ];
      if (middle < loudest * 0.3 || middle < left || middle <= right) continue;
      const shift = (right - left) / (2 * (2 * middle - left - right));
      const hz = first + (bin + shift) * BIN_HZ;
      const pitch = Math.max(0, Math.round((hz - LOWEST_HZ - RISE_HZ / 2) / STEP_HZ));
      const now = (at / rate) * 1_000;
      const run = runs.findLast((one) => one.pitch === pitch);
      const point = { hz, level: middle };
      const isJump = Math.abs(hz - (run?.points.at(-1)?.hz ?? hz)) > JUMP_HZ;
      if (run && !isJump && now - run.ends <= SAME_WITHIN_MS) {
        run.ends = now;
        run.points.push(point);
      } else runs.push({ pitch, begins: now, ends: now, points: [point] });
    }
  }

  const half = (WINDOW_S * 1_000) / 2;
  return runs
    .filter(({ points }) => points.length >= 4)
    .map(({ pitch, begins, ends, points }) => {
      // The first and last windows are half empty.
      const inner = points.length > 8 ? points.slice(2, -2) : points;
      const place = ({ hz }: { hz: number }): number => (hz - pitchHz(pitch)) / RISE_HZ;
      const levels = inner.map(({ level }) => level).toSorted((a, b) => a - b);
      return {
        pitch,
        at_ms: begins + half,
        length_ms: ends - begins,
        from: place(inner[0] as { hz: number }),
        to: place(inner.at(-1) as { hz: number }),
        gain: (levels[levels.length >> 1] as number) / LOUD,
        gain_at_first: (inner[1]?.level ?? 0) / LOUD,
      };
    });
}
