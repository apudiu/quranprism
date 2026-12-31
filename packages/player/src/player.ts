import type { SurahAnswer } from "./contracts";
import { step } from "./machine";
import type { AudioOutput } from "./output";
import { initial } from "./state";
import type { AskCommand, Command, Event, NoAnswer, PageEvent, State, WriteCommand } from "./state";
import { look } from "./view";
import type { View } from "./view";

export interface Around {
  output: AudioOutput;
  /**
   * Asks the API for a Reciter's Surah. What it throws counts as no network. It has to give up
   * by itself after some 20 seconds: the player has no clock and waits for as long as it takes.
   */
  ask: (command: AskCommand) => Promise<SurahAnswer | NoAnswer>;
  /** Keeps a position. */
  write: (command: WriteCommand) => void;
  /** Milliseconds since 1970. */
  now: () => number;
  /** After every change. */
  changed: (view: View) => void;
  /** What one of the others threw. The player goes on. */
  report: (error: unknown) => void;
  /** The volume of the listener on this device, 0 to 100 (`PB-17`). */
  volume: number;
}

/** Joins the state machine to what is around it. It decides nothing. */
export function createPlayer(around: Around): {
  send: (event: PageEvent) => void;
  view: () => View;
} {
  const { output, volume } = around;
  let state: State = initial({ volume, can_set_volume: output.can_set_volume });
  const waiting: Event[] = [];
  let isRunning = false;

  function run(command: Command): void {
    if (command.type === "write") around.write(command);
    else if (command.type === "ask") void ask(command);
    else output.do(command);
  }

  /** A storage that is full, or a page with a fault, must not stop a recitation. */
  function safely(run: () => void): void {
    try {
      run();
    } catch (error) {
      around.report(error);
    }
  }

  async function ask(command: AskCommand): Promise<void> {
    const { n } = command;
    let answer: SurahAnswer | NoAnswer;
    try {
      answer = await around.ask(command);
    } catch {
      answer = "network";
    }
    receive(
      typeof answer === "string"
        ? { type: "no_answer", n, why: answer }
        : { type: "answer", n, answer },
    );
  }

  /** One event after the other, also if an output reports while it is being told something. */
  function receive(event: Event): void {
    waiting.push(event);
    if (isRunning) return;
    isRunning = true;
    const before = state;
    try {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const result = step(state, next, around.now());
        ({ state } = result);
        for (const command of result.commands) safely(() => run(command));
      }
    } finally {
      isRunning = false;
    }
    if (state !== before) safely(() => around.changed(look(state)));
  }

  output.listen(receive);
  return { send: receive, view: () => look(state) };
}
