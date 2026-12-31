import { describe, expect, it } from "vitest";
import type { SurahAnswer } from "./contracts";
import { createPlayer } from "./player";
import type { AskCommand, NoAnswer } from "./state";
import { FakeOutput, fakeAnswer } from "./testing";
import { Room, answerOf, setupOf } from "./testing-room";

const HOUR = 3_600_000;
const BROKEN = "en-1/112/3-3?1a";
const setup = setupOf(["ar", "en"], [[112, 2, 112, 4]]);
const whole = ["ar-1/112/2-2", "en-1/112/2-2", "ar-1/112/3-3", "en-1/112/3-3"];
const end = ["ar-1/112/4-4", "en-1/112/4-4"];

/** From the second question on, the API says something else about the English. */
function roomWith(second: (command: AskCommand) => SurahAnswer | NoAnswer): Room {
  let questions = 0;
  const room = new Room((command) => {
    if (command.language !== "en" || questions++ === 0) return answerOf(command);
    return second(command);
  });
  room.output.broken.add(BROKEN);
  return room.start(setup);
}
const again = (more: Partial<Parameters<typeof fakeAnswer>[0]>) => (command: AskCommand) =>
  fakeAnswer({ surah: command.surah, language: "en", slug: command.reciter, ...more });

describe("a file that does not load (PB-31)", () => {
  it("is tried again, asked for again, and then the listener chooses", () => {
    const room = roomWith(answerOf);
    room.output.advance(HOUR);
    expect(room.output.commands.filter((c) => c.type === "load" && c.url === BROKEN)).toHaveLength(
      3,
    );
    expect(room.asked.filter(({ language }) => language === "en")).toHaveLength(2);
    expect(room.view).toMatchObject({
      status: "stuck",
      trouble: { kind: "file", stuck: true, surah: 112, language: "en", from: 3, to: 3 },
    });
    expect(room.files).toEqual(whole.slice(0, 3));
  });

  it("goes on by itself if a later try works", () => {
    const room = roomWith(answerOf);
    while (!room.view.trouble) room.output.advance(50);
    expect(room.view).toMatchObject({ status: "waiting", trouble: { stuck: false } });
    room.output.broken.clear();
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole, ...end]);
    expect(room.view.trouble).toBeNull();
  });

  it("is skipped only by the listener, and nothing else with it", () => {
    const room = roomWith(answerOf);
    room.output.advance(HOUR);
    room.send({ type: "skip" });
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole.slice(0, 3), ...end]);
  });

  it("is heard after all if the listener tries again", () => {
    for (const type of ["retry", "play"] as const) {
      const room = roomWith(answerOf);
      room.output.advance(HOUR);
      room.output.broken.clear();
      room.send({ type });
      room.output.advance(HOUR);
      expect(room.files).toEqual([...whole, ...end]);
    }
  });

  it("is not tried again by an answer that nobody needs any more", () => {
    const room = roomWith(answerOf);
    room.output.advance(HOUR);
    room.slow = true;
    room.send({ type: "setup", setup: setupOf(["ar", "en", "fr"], [[112, 2, 112, 4]]) });
    room.send({ type: "setup", setup });
    room.output.advance(HOUR);
    room.answer();
    room.output.advance(HOUR);
    const { length } = room.output.commands;
    expect(room.view.status).toBe("stuck");
    room.answer();
    expect(room.output.commands).toHaveLength(length);
  });

  it("comes from a new address if the text is the same", () => {
    const room = roomWith(again({ release: "b" }));
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole, ...end]);
    expect(room.output.heard.some((piece) => "url" in piece && piece.url.endsWith("1b"))).toBe(
      true,
    );
  });

  it("begins at the start of another recording of the same words", () => {
    const room = new Room().start(setup);
    while (!room.output.sounding?.startsWith("en-1/112/3")) room.output.advance(50);
    room.output.advance(400);
    room.output.broken.add(BROKEN);
    room.api = again({ release: "b", duration_ms: () => 2_000 });
    room.output.advance(10_000);
    expect(room.output.heard).toContainEqual(
      expect.objectContaining({ url: "en-1/112/3-3?1b", from_ms: 0, to_ms: 2_000 }),
    );
  });

  it("gets all its tries again when it came further, as on a poor line", () => {
    const room = new Room((c) =>
      fakeAnswer({
        surah: c.surah,
        language: c.language,
        slug: c.reciter,
        duration_ms: () => 20_000,
      }),
    ).start(setupOf(["ar"], [[112, 4, 112, 4]]));
    for (let turn = 0; turn < 8; turn++) {
      room.output.advance(1_500);
      room.output.offline = true;
      room.output.advance(100);
      room.output.offline = false;
      room.output.advance(1_000);
    }
    expect(room.view.status).toBe("playing");
    expect(room.asked).toHaveLength(1);
  });

  it("does not ask for ever if each new address is broken too", () => {
    let release = 0;
    const room = roomWith((command) => {
      const answer = again({ release: `b${++release}` })(command);
      answer.tracks.forEach(({ url }) => room.output.broken.add(url));
      return answer;
    });
    room.output.advance(HOUR);
    expect(room.view.status).toBe("stuck");
    expect(release).toBe(1);
  });

  it("goes on at the place where it broke off", () => {
    const room = new Room().start(setup);
    while (!room.output.sounding?.startsWith("en-1/112/3")) room.output.advance(50);
    room.output.advance(400);
    room.output.broken.add(BROKEN);
    room.output.advance(100);
    room.output.broken.clear();
    room.output.advance(HOUR);
    const pieces = room.output.heard.filter((piece) => "url" in piece && piece.url === BROKEN);
    expect(pieces).toHaveLength(2);
    expect(pieces[1]).toMatchObject({ from_ms: (pieces[0] as { to_ms: number }).to_ms });
  });
});

describe("a language that is not there (PB-32)", () => {
  it.each(["withdrawn", "blocked", "text"] as const)("is left out: %s", (why) => {
    const room = new Room((command) => (command.language === "en" ? why : answerOf(command)));
    room.start(setup);
    expect(room.view.missing).toEqual([{ language: "en", reciter: "en-1", why }]);
    expect(room.view).toMatchObject({ surah: 112, trouble: null });
    room.output.advance(HOUR);
    expect(room.files).toEqual(["ar-1/112/2-2", "ar-1/112/3-3", "ar-1/112/4-4"]);
  });

  it("is left out if it has no Reciter, or an answer with a hole", () => {
    const none = { ...setup, reciters: { "112": { ar: "ar-1" } } };
    expect(new Room().start(none).view.missing).toEqual([
      { language: "en", reciter: null, why: "no_reciter" },
    ]);
    const room = new Room((command) => {
      const answer = answerOf(command) as SurahAnswer;
      return command.language === "en" ? { ...answer, tracks: answer.tracks.slice(1) } : answer;
    });
    expect(room.start(setup).view.missing).toMatchObject([{ why: "unsound" }]);
  });

  it("is left out from the middle on if it is withdrawn, and the Arabic is not read again", () => {
    const room = roomWith(() => "withdrawn");
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole.slice(0, 3), "ar-1/112/4-4"]);
    expect(room.view.missing).toMatchObject([{ language: "en", why: "withdrawn" }]);
  });

  it("never mixes two versions in one Surah, and offers to begin anew (CMP-3, S37)", () => {
    const room = roomWith(again({ version: "2" }));
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole.slice(0, 3), "ar-1/112/4-4"]);
    expect(room.view.missing).toMatchObject([{ language: "en", why: "other_version" }]);
    room.send({ type: "anew" });
    room.send({ type: "play" });
    room.output.heard.length = 0;
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole, ...end]);
    expect(room.output.heard.every((p) => !("url" in p) || !/en.*\?1/.test(p.url))).toBe(true);
  });

  it("stops if nothing is left, instead of passing over the Surah", () => {
    const room = new Room(({ surah, ...rest }) =>
      surah === 112 ? "withdrawn" : answerOf({ surah, ...rest }),
    );
    room.start(setupOf(["ar"], [[112, 1, 113, 1]]));
    room.output.advance(HOUR);
    expect(room.view).toMatchObject({
      status: "stuck",
      surah: 112,
      trouble: { kind: "nothing_to_play", language: null },
    });
    room.send({ type: "skip" });
    room.output.advance(HOUR);
    expect(room.files).toEqual(["ar-1/113/0-0", "ar-1/113/1-1"]);
  });
});

describe("no network for a while", () => {
  it("waits, tries by itself, and goes on when it is back", () => {
    const room = new Room();
    let isOnline = false;
    room.api = (command) => (isOnline ? answerOf(command) : "network");
    room.start(setup);
    room.output.advance(10_000);
    expect(room.view).toMatchObject({
      status: "waiting",
      trouble: { kind: "network", stuck: false, surah: 112, language: "ar" },
      missing: [],
    });
    isOnline = true;
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole, ...end]);
  });

  it("gives up after some minutes, and begins at once when the browser is online", () => {
    const room = new Room(() => "network").start(setup);
    room.output.advance(HOUR);
    expect(room.view).toMatchObject({ status: "stuck", trouble: { kind: "network" } });
    room.api = answerOf;
    room.send({ type: "online" });
    expect(room.view.trouble).toBeNull();
    room.output.advance(HOUR);
    expect(room.files).toEqual([...whole, ...end]);
  });

  it("tells a lost network from a broken file, and loses nothing", () => {
    const room = new Room().start(setup);
    room.output.advance(600);
    room.output.offline = true;
    room.api = () => "network";
    room.output.advance(30_000);
    expect(room.view.trouble).toMatchObject({ kind: "network", language: "ar", from: 2 });
    room.output.offline = false;
    room.api = answerOf;
    room.output.advance(HOUR);
    expect(room.view.status).toBe("finished");
    expect(room.files).toEqual([
      "ar-1/112/2-2[0-600]",
      "ar-1/112/2-2[600-1002]",
      ...whole.slice(1),
      ...end,
    ]);
  });

  it("plays without the language that does not come, if the listener says so", () => {
    const room = new Room((c) => (c.language === "en" ? "network" : answerOf(c))).start(setup);
    room.output.advance(1_000);
    expect(room.files).toEqual([]);
    room.send({ type: "skip" });
    room.output.advance(HOUR);
    expect(room.files).toEqual(["ar-1/112/2-2", "ar-1/112/3-3", "ar-1/112/4-4"]);
    expect(room.view.missing).toMatchObject([{ language: "en", why: "skipped" }]);
  });

  it("asks again in time if the next Surah did not come at first", () => {
    let fails = 1;
    const room = new Room((c) => (c.surah === 113 && fails-- > 0 ? "network" : answerOf(c)));
    room.start(setupOf(["ar"], [[112, 3, 113, 1]]));
    room.output.advance(HOUR);
    expect(room.story).toEqual([
      "ar-1/112/3-3",
      "700",
      "ar-1/112/4-4",
      "700",
      "ar-1/113/0-0",
      "700",
      "ar-1/113/1-1",
    ]);
  });
});

it("stops when the system does, and goes on from there", () => {
  const room = new Room().start(setup);
  room.output.advance(300);
  room.output.interrupt();
  expect(room.view).toMatchObject({ status: "paused", playing: false });
  room.output.advance(HOUR);
  room.send({ type: "play" });
  room.output.advance(HOUR);
  expect(room.files).toEqual([...whole, ...end]);
});

it("stops when the system does while nothing is in place, and stays silent when the answers come", async () => {
  const output = new FakeOutput();
  const answers: (() => void)[] = [];
  const player = createPlayer({
    output,
    ask: (command) => new Promise((done) => answers.push(() => done(answerOf(command)))),
    write: () => {},
    now: () => output.now_ms,
    changed: () => {},
    report: (error) => {
      throw error;
    },
    volume: 100,
  });
  player.send({ type: "open", setup });
  player.send({ type: "play" });
  output.interrupt();
  expect(player.view()).toMatchObject({ status: "loading", playing: false });
  for (const answer of answers) answer();
  await Promise.resolve();
  await Promise.resolve();
  expect(player.view()).toMatchObject({ status: "paused", passage: { from: 2, to: 2 } });
  expect(output.busy_with).toBeNull();
});

it("says so while a file stands still, until it sounds again", () => {
  const room = new Room().start(setup);
  room.output.advance(300);
  expect(room.view.status).toBe("playing");
  room.output.wait();
  expect(room.view).toMatchObject({ status: "loading", playing: true, trouble: null });
  room.output.advance(300);
  expect(room.view.status).toBe("playing");
});
