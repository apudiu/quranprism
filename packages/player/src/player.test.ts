import { expect, it, vi } from "vitest";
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
    volume: 100,
  });
  player.send({ type: "open", setup: setupOf(["ar"], [[1, 1, 1, 1]]) });
  await vi.waitFor(() => expect(player.view().trouble?.kind).toBe("network"));
});
