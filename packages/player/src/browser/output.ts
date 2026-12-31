import type { AudioOutput } from "../output";
import type { OutputCommand, Report } from "../state";
import { Ahead } from "./ahead";
import { silenceOf } from "./silence";

/** A file that neither sounds nor comes any further for so long does not come. */
const STALLED_MS = 15_000;
const LOOK_EVERY_MS = 1_000;
/**
 * A file that ends so much sooner than was announced was cut off. Browsers and ffmpeg differ by
 * less, and mostly the browser plays longer.
 */
const CUT_OFF_MS = 250;
/** The next file is fetched once so much of this one is there: it must not take its line. */
const ENOUGH_S = 20;
/** Further ahead of the clock than this, a part of the file was passed over. */
const PASSED_OVER_MS = 1_000;
const AWAKE_MS = 10_000;

interface Held {
  /** Null for the silence that only keeps the page awake. */
  n: number | null;
  /** Null for a silence. */
  url: string | null;
  length_ms: number;
  /** Where it begins or was last heard, and when that was. */
  at_ms: number;
  when: number;
  /** What was said of it last. After that there is nothing more to say. */
  over: "ended" | "failed" | null;
  /** It comes over the network while it is played. */
  is_streamed: boolean;
}

/**
 * The player's sound in a browser: one audio element that gets one file after the other.
 *
 * What the browser tells comes late, twice, or for the file before. So an event is only the
 * moment to look at the element, and what the element says is what is reported.
 */
export class BrowserOutput implements AudioOutput {
  readonly can_set_volume: boolean;
  readonly #audio: HTMLAudioElement;
  readonly #ahead = new Ahead();
  #report: (report: Report) => void = () => {};
  #held: Held | null = null;
  /** Whether there should be sound now. The element may see that differently. */
  #wants = false;
  /** The address of the silence in the element, to be given back. */
  #silence: string | null = null;
  #clock: ReturnType<typeof setInterval> | undefined;
  /** Since when nothing has moved, counted in looks, because a page may sleep in between. */
  #still = { ms: 0, at: -1, looked: 0 };

  constructor(audio: HTMLAudioElement, can_set_volume: boolean) {
    this.#audio = audio;
    this.can_set_volume = can_set_volume;

    const look = (): void => this.#look();
    const on = (type: keyof HTMLMediaElementEventMap, then: () => void): void =>
      audio.addEventListener(type, then);
    on("play", look);
    on("pause", look);
    on("playing", () => {
      this.#look();
      this.#tell();
    });
    on("timeupdate", () => {
      this.#tell();
      this.#fetchAhead();
    });
    on("waiting", () => {
      if (audio.readyState < audio.HAVE_FUTURE_DATA) this.#standsStill();
    });
    on("ended", () => this.#end());
    on("error", () => {
      if (audio.error) this.#fail();
    });
    on("progress", () => {
      this.#still.ms = 0;
      this.#fetchAhead();
    });

    // A page that comes back may have missed what happened to its sound.
    document.addEventListener("visibilitychange", look);
    document.addEventListener("resume", look);
    addEventListener("pageshow", look);
    // Whoever leaves the page stops it, or a browser would go on by itself when they come back.
    const leave = (): void => {
      if (this.#wants) this.#interrupted();
    };
    document.addEventListener("freeze", leave);
    addEventListener("pagehide", leave);
  }

  listen(report: (report: Report) => void): void {
    this.#report = report;
  }

  do(command: OutputCommand): void {
    switch (command.type) {
      case "load":
        return this.#load(command);
      case "silence":
        this.#rest();
        this.#beSilent(command.n, command.ms);
        return;
      case "play":
        return this.#play();
      case "pause":
        this.#rest();
        return;
      case "stop":
        this.#held = null;
        // More is to come: a page without a sound would be put to sleep before it is there.
        if (this.#wants) this.#play();
        else this.#rest();
        return;
      case "gain":
        this.#audio.volume = command.gain;
        return;
      case "prepare":
        this.#ahead.name(command.url);
        this.#fetchAhead();
        return;
    }
  }

  // -------------------------------------------------------------- what is in place

  #load({ n, url, offset_ms, duration_ms, gain }: Extract<OutputCommand, { type: "load" }>): void {
    const audio = this.#audio;
    const old = this.#held;
    // A file that came over the network is asked for again when it repeats, unless it is in memory.
    const isBetterThere = old?.is_streamed === true && this.#ahead.has(url);
    const isInPlace = old?.url === url && old.over !== "failed" && !audio.error && !isBetterThere;
    this.#rest();
    // Before the first sound of this file, and after the last of the one before.
    if (gain !== null) audio.volume = gain;
    const held = { n, url, length_ms: duration_ms, at_ms: offset_ms, when: 0, over: null };
    if (isInPlace) this.#held = { ...held, is_streamed: old.is_streamed };
    else {
      const src = this.#ahead.take(url);
      this.#hold({ ...held, is_streamed: src === null }, src ?? url);
    }
    audio.currentTime = offset_ms / 1_000;
  }

  /** Without a number it goes on until something else comes. */
  #beSilent(n: number | null, ms: number): Held {
    const held: Held = {
      ...{ n, url: null, length_ms: ms, at_ms: 0, when: 0 },
      ...{ over: null, is_streamed: false },
    };
    const src = URL.createObjectURL(silenceOf(ms));
    this.#hold(held, src);
    this.#silence = src;
    return held;
  }

  #hold(held: Held, src: string): void {
    this.#held = held;
    this.#audio.loop = held.n === null;
    this.#audio.src = src;
    // A place that was asked for before the last file was known would else be taken for this one.
    this.#audio.currentTime = 0;
    if (this.#silence !== null) URL.revokeObjectURL(this.#silence);
    this.#silence = null;
  }

  #rest(): void {
    this.#wants = false;
    clearInterval(this.#clock);
    this.#clock = undefined;
    if (this.#audio.paused) return;
    this.#audio.pause();
    this.#note();
  }

  #play(): void {
    const audio = this.#audio;
    // With nothing in place this is the tap that allows a sound later, or a wait for answers.
    const { n, at_ms, length_ms } = this.#held ?? this.#beSilent(null, AWAKE_MS);
    this.#wants = true;
    if (this.#held) this.#held = { ...this.#held, when: performance.now() };
    this.#still = { ms: 0, at: -1, looked: performance.now() };
    this.#clock ??= setInterval(() => this.#watch(), LOOK_EVERY_MS);
    // To play from the end would mean to begin again.
    if (audio.ended) return this.#end();
    if (at_ms >= length_ms) return this.#over();
    if (audio.error) {
      // It failed while nobody wanted to hear it: that was another moment.
      audio.load();
      audio.currentTime = at_ms / 1_000;
    }
    // Refused for want of a tap, or because the file is broken. The element rests, or has an error.
    audio.play().catch(() => {
      if (this.#wants && this.#held?.n === n && !this.#held.over) this.#look();
    });
  }

  #fetchAhead(): void {
    if (!this.#wants || !this.#held) return;
    if (!this.#held.is_streamed || this.#hasEnough()) this.#ahead.start();
  }

  #hasEnough(): boolean {
    const { networkState, NETWORK_IDLE, buffered, currentTime, duration } = this.#audio;
    if (networkState === NETWORK_IDLE) return true;
    const until = Math.min(duration - 0.1, currentTime + ENOUGH_S);
    for (let i = 0; i < buffered.length; i++)
      if (buffered.start(i) <= currentTime && buffered.end(i) >= until) return true;
    return false;
  }

  // -------------------------------------------------------------- what is reported

  /** Whether the element does what it should. If not, the system did something to it. */
  #look(): void {
    const audio = this.#audio;
    if (!this.#wants) {
      // A browser may go on by itself after a call. Nobody asked for it.
      if (!audio.paused) audio.pause();
    } else if (audio.error) this.#fail();
    else if (audio.paused && !audio.ended) this.#interrupted();
  }

  #interrupted(): void {
    const n = this.#held?.n ?? null;
    this.#rest();
    this.#report({ type: "interrupted", n });
  }

  /** What is in place and should sound: only of that is anything said. */
  #current(): (Held & { n: number }) | null {
    const held = this.#held;
    return this.#wants && held && held.n !== null && !held.over
      ? (held as Held & { n: number })
      : null;
  }

  #tell(): void {
    const { paused, ended, seeking, readyState, HAVE_FUTURE_DATA, currentTime } = this.#audio;
    const held = this.#current();
    if (!held?.url || paused || ended || seeking || readyState < HAVE_FUTURE_DATA) return;
    // Then the player takes it up again where it was last heard.
    if (currentTime * 1_000 > this.#atMost(held) + PASSED_OVER_MS) return this.#fail();
    this.#note();
    this.#report({ type: "time", n: held.n, offset_ms: currentTime * 1_000 });
  }

  /** Remembers how far it is. At the end the element says nothing about that any more. */
  #note(): void {
    const { ended, readyState, HAVE_METADATA, currentTime } = this.#audio;
    if (!this.#held || ended || readyState < HAVE_METADATA) return;
    this.#held = { ...this.#held, at_ms: currentTime * 1_000, when: performance.now() };
  }

  #standsStill(): void {
    const held = this.#current();
    if (held?.url) this.#report({ type: "waiting", n: held.n });
  }

  /** How far it can be by now. */
  #atMost({ at_ms, when }: Held): number {
    return at_ms + performance.now() - when;
  }

  #end(): void {
    const held = this.#current();
    if (!held || !this.#audio.ended) return;
    // Of a file that lacks its end, a browser says that it was played to the length in its header.
    const at_ms = Math.min(this.#atMost(held), this.#audio.currentTime * 1_000);
    if (held.url !== null && at_ms < held.length_ms - CUT_OFF_MS) this.#fail();
    else this.#over();
  }

  #over(): void {
    const held = this.#current();
    if (!held) return;
    this.#held = { ...held, over: "ended" };
    this.#report({ type: "ended", n: held.n });
  }

  #fail(): void {
    const held = this.#current();
    if (!held) return;
    this.#held = { ...held, over: "failed" };
    if (held.url !== null) this.#ahead.forget(held.url);
    this.#report({ type: "failed", n: held.n });
  }

  /** What no event tells for certain: that nothing happens any more. */
  #watch(): void {
    this.#look();
    if (!this.#current()) return;
    const now = performance.now();
    const { currentTime } = this.#audio;
    const { ms, at, looked } = this.#still;
    const passed = Math.min(now - looked, 2 * LOOK_EVERY_MS);
    this.#still = { ms: currentTime === at ? ms + passed : 0, at: currentTime, looked: now };
    // WebKit says that it has data while it waits for them.
    if (currentTime === at) this.#standsStill();
    if (this.#still.ms >= STALLED_MS) this.#fail();
  }
}
