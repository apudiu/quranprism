import { expect } from "vitest";
import type { Layer, Setup, SurahAnswer } from "./contracts";
import { step } from "./machine";
import { initial } from "./state";
import type { AskCommand, Event, NoAnswer, State, WriteCommand } from "./state";
import { FakeOutput, fakeAnswer } from "./testing";
import { look } from "./view";
import type { View } from "./view";

type Api = (command: AskCommand) => SurahAnswer | NoAnswer;

export const answerOf: Api = ({ surah, language, reciter }) =>
  fakeAnswer({ surah, language, slug: reciter });

/** A setup in which each language has the Reciter `ar-1`, `en-1` … for every Surah. */
export function setupOf(
  languages: string[],
  items: [surah_from: number, ayah_from: number, surah_to: number, ayah_to: number][],
  more: Partial<Setup> = {},
): Setup {
  const reciters: Setup["reciters"] = {};
  for (let surah = 1; surah <= 114; surah++)
    reciters[surah] = Object.fromEntries(languages.map((language) => [language, `${language}-1`]));
  return {
    items: items.map(([surah_from, ayah_from, surah_to, ayah_to]) => ({
      surah_from,
      ayah_from,
      surah_to,
      ayah_to,
    })),
    layers: languages.map((language): Layer => ({ language, volume_pct: 100 })),
    reciters,
    pause_language_ms: 500,
    pause_passage_ms: 700,
    ...more,
  };
}

/** The player with a fake output and a fake API, and somebody who checks it after each event. */
export class Room {
  readonly output: FakeOutput;
  readonly asked: AskCommand[] = [];
  readonly written: (WriteCommand & { at_ms: number })[] = [];
  /** The questions without an answer, while `slow` is on. */
  readonly open: AskCommand[] = [];
  slow = false;
  state: State;

  constructor(
    public api: Api = answerOf,
    { can_set_volume = true, volume = 100 } = {},
  ) {
    this.output = new FakeOutput({ can_set_volume });
    this.output.listen((report) => this.send(report));
    this.state = initial({ volume, can_set_volume });
  }

  get view(): View {
    return look(this.state);
  }

  /** In which item each piece of `output.heard` was heard. */
  readonly items: number[] = [];

  send(event: Event): void {
    while (this.items.length < this.output.heard.length) this.items.push(this.view.item);
    const { state, commands } = step(this.state, event, this.output.now_ms);
    this.state = state;
    const asks: AskCommand[] = [];
    for (const command of commands) {
      if (command.type === "ask") asks.push(command);
      else if (command.type === "write")
        this.written.push({ ...command, at_ms: this.output.now_ms });
      else this.output.do(command);
    }
    this.#check();
    this.asked.push(...asks);
    this.open.push(...asks);
    if (!this.slow) this.answer();
  }

  /** Answers what is open now. */
  answer(): void {
    for (const command of this.open.splice(0)) {
      const { n } = command;
      const answer = this.api(command);
      this.send(
        typeof answer === "string"
          ? { type: "no_answer", n, why: answer }
          : { type: "answer", n, answer },
      );
    }
  }

  start(setup: Setup): this {
    this.send({ type: "open", setup });
    this.send({ type: "play" });
    return this;
  }

  /** What was heard: `ar-1/112/1-1`, with `[from-to]` if it was not whole, and pauses in ms. */
  get story(): string[] {
    return this.output.heard.map((piece) => {
      if ("silence_ms" in piece) return String(piece.silence_ms);
      const [name = ""] = piece.url.split("?");
      const [from = 0, to = 0] = (name.split("/")[2] ?? "").split("-").map(Number);
      const length = (to - from + 1) * 1_000 + from;
      const isWhole = piece.from_ms === 0 && piece.to_ms === length;
      return isWhole ? name : `${name}[${piece.from_ms}-${piece.to_ms}]`;
    });
  }

  /** The same without the pauses. */
  get files(): string[] {
    return this.story.filter((piece) => piece.includes("/"));
  }

  /** What has to be true after every event, whatever happened. */
  #check(): void {
    const { state, output, view } = this;
    const { doing } = state;
    const { sounding } = output;
    if (sounding !== null) {
      expect(view.reading?.track.url).toBe(sounding);
      expect(view.lines.flatMap(({ tracks }) => tracks)).toContain(view.reading?.track);
    }
    const isBusy = doing.kind === "sound" || doing.kind === "silence";
    expect(output.busy_with).toBe(isBusy && state.playing ? doing.n : null);
    if (doing.kind === "sound") expect(state.queue[state.at]).toBeDefined();
    if (doing.kind === "answers")
      expect(Object.values(state.here?.slots ?? {}).some((slot) => slot.state === "asked")).toBe(
        true,
      );
    expect(doing.kind === "stuck").toBe(state.trouble?.stuck === true);
    if (doing.kind === "finished") {
      expect(state.playing).toBe(false);
      // Nothing is left to seek in.
      expect(state.queue[state.at]).toBeUndefined();
    }
    const { repeat } = state;
    if ("times" in repeat && repeat.times !== null) {
      expect(repeat.left).toBeGreaterThanOrEqual(1);
      expect(repeat.left).toBeLessThanOrEqual(repeat.times);
    }
  }
}
