import { expect, it, vi } from "vitest";
import type { AudioOutput } from "./output";
import { createPlayer } from "./player";
import type { AskCommand } from "./state";
import { FakeOutput } from "./testing";
import { answerOf, setupOf } from "./testing-room";

it("joins the machine to an output, the API and the page", async () => {
  const output = new FakeOutput();
  const changed = vi.fn();
  const write = vi.fn();
  const player = createPlayer({
    output,
    ask: (command: AskCommand) => Promise.resolve(answerOf(command)),
    write,
    now: () => output.now_ms,
    changed,
    report: () => {},
    volume: 70,
  });
  player.send({ type: "open", setup: setupOf(["ar", "en"], [[1, 1, 1, 1]]) });
  player.send({ type: "play" });
  expect(player.view().status).toBe("loading");
  await vi.waitFor(() => expect(output.sounding).toBe("ar-1/1/1-1?1a"));
  output.advance(10_000);
  expect(output.heard).toMatchObject([
    { url: "ar-1/1/1-1?1a", gain: 0.7 },
    { silence_ms: 500 },
    { url: "en-1/1/1-1?1a" },
  ]);
  expect(changed.mock.lastCall?.[0]).toMatchObject({ status: "finished" });
  expect(write).toHaveBeenCalled();
});

it("takes a question that throws for a lost network", async () => {
  const output = new FakeOutput();
  const player = createPlayer({
    output,
    ask: () => Promise.reject(new Error("no")),
    write: () => {},
    now: () => 0,
    changed: () => {},
    report: () => {},
    volume: 100,
  });
  player.send({ type: "open", setup: setupOf(["ar"], [[1, 1, 1, 1]]) });
  await vi.waitFor(() => expect(player.view().trouble?.kind).toBe("network"));
});

it("goes on when the page throws, and says what", async () => {
  const output = new FakeOutput();
  const report = vi.fn();
  const full = new Error("the storage is full");
  const player = createPlayer({
    output,
    ask: (command) => Promise.resolve(answerOf(command)),
    write: () => {
      throw full;
    },
    now: () => output.now_ms,
    changed: () => {},
    report,
    volume: 100,
  });
  player.send({ type: "open", setup: setupOf(["ar"], [[1, 1, 1, 2]]) });
  player.send({ type: "play" });
  await vi.waitFor(() => expect(output.sounding).not.toBeNull());
  player.send({ type: "pause" });
  expect(player.view().status).toBe("paused");
  expect(report).toHaveBeenCalledWith(full);
  player.send({ type: "play" });
  output.advance(60_000);
  expect(player.view().status).toBe("finished");
});

it("takes one report after the other, also while it tells the output something", async () => {
  // This one says that a file is over in the very moment in which it is loaded.
  const loaded: string[] = [];
  const told: string[] = [];
  let isOn = false;
  let tell: Parameters<AudioOutput["listen"]>[0] = () => {};
  let n = 0;
  const output: AudioOutput = {
    can_set_volume: true,
    listen: (report) => {
      tell = report;
    },
    do: (command) => {
      told.push(command.type);
      if (command.type === "load") loaded.push(command.url);
      if (command.type === "load" || command.type === "silence") ({ n } = command);
      if (command.type === "play") isOn = true;
      if (isOn && (command.type === "load" || command.type === "play")) tell({ type: "ended", n });
    },
  };
  const player = createPlayer({
    output,
    ask: (command) => Promise.resolve(answerOf(command)),
    write: () => {},
    now: () => 0,
    changed: () => {},
    report: (error) => {
      throw error;
    },
    volume: 100,
  });
  player.send({ type: "open", setup: setupOf(["ar", "en"], [[1, 1, 1, 2]]) });
  player.send({ type: "play" });
  await vi.waitFor(() => expect(player.view().status).toBe("finished"));
  expect(loaded).toEqual(["ar-1/1/1-1?1a", "en-1/1/1-1?1a", "ar-1/1/2-2?1a", "en-1/1/2-2?1a"]);
  // What belongs together is told together: no "play" of an earlier file comes after the end.
  expect(told.slice(-2).toSorted()).toEqual(["pause", "stop"]);
});
