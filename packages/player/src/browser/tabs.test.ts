import { afterEach, expect, it, vi } from "vitest";

import { Tabs } from "./tabs";

const open: Tabs[] = [];
/** A tab, and whether it plays. */
function tab(): { tabs: Tabs; plays: boolean; stopped: number; play: () => void } {
  const one = {
    plays: false,
    stopped: 0,
    tabs: new Tabs(() => {
      one.plays = false;
      one.stopped += 1;
    }),
    play() {
      one.plays = true;
      one.tabs.begin();
    },
  };
  open.push(one.tabs);
  return one;
}
const soon = (): Promise<void> => new Promise((done) => setTimeout(done, 60));
afterEach(() => {
  for (const one of open.splice(0)) one.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("the one that begins stops the others", async () => {
  const [a, b, c] = [tab(), tab(), tab()];
  a.play();
  await soon();
  b.play();
  await soon();
  expect([a.plays, b.plays, c.plays]).toEqual([false, true, false]);
  a.play();
  await soon();
  expect([a.plays, b.plays]).toEqual([true, false]);
  expect(c.stopped).toBe(0);
});

it("the next file is not a new turn", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
  const [a, b] = [tab(), tab()];
  a.play();
  await soon();
  now.mockReturnValue(2_000);
  b.play();
  // The message is on its way when `a` puts in its next file.
  now.mockReturnValue(3_000);
  a.play();
  await soon();
  expect([a.plays, b.plays]).toEqual([false, true]);
});

it.each([2, 5])("of %i that begin in the same moment exactly one goes on", async (many) => {
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  const said = vi.spyOn(BroadcastChannel.prototype, "postMessage");
  const all = Array.from({ length: many }, tab);
  for (const one of all) one.play();
  await soon();
  expect(all.filter(({ plays }) => plays)).toHaveLength(1);
  // It comes to rest, too.
  const { length } = said.mock.calls;
  expect(length).toBeLessThan(many * many + many);
  await soon();
  expect(said.mock.calls).toHaveLength(length);
});

it("a clock that was set back takes the turn from nobody", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(9_000);
  const [a, b] = [tab(), tab()];
  a.play();
  await soon();
  now.mockReturnValue(1_000);
  b.play();
  await soon();
  expect([a.plays, b.plays]).toEqual([false, true]);
  // One that knows nothing of it is told, and wins with the next tap.
  now.mockReturnValue(500);
  const c = tab();
  c.play();
  await soon();
  expect([b.plays, c.plays]).toEqual([true, false]);
  c.play();
  await soon();
  expect([b.plays, c.plays]).toEqual([false, true]);
});

it("goes without where a browser has no channel", () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const a = tab();
  a.play();
  a.tabs.close();
  a.tabs.open();
  expect(a.plays).toBe(true);
});
