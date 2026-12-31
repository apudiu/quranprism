// What a real browser does too seldom, too late or too well to be waited for. The element and the
// page are made up; what is heard in real browsers is in `bench/`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Report } from "../state";
import type { AudioOutput } from "../output";
import { createBrowserOutput } from "./index";

const FILE = "https://files.example/1.mp3";
const NEXT = "https://files.example/2.mp3";

/** An audio element whose clock is that of the test. */
class Element extends EventTarget {
  readonly HAVE_METADATA = 1;
  readonly HAVE_FUTURE_DATA = 3;
  readonly NETWORK_IDLE = 1;
  networkState = 1;
  readyState = 4;
  preload = "";
  loop = false;
  error: object | null = null;
  seeking = false;
  paused = true;
  plays = 0;
  /** What there is of the file, whatever its header says. */
  length_s = 10;
  duration = 10;
  buffered = { length: 1, start: () => 0, end: () => 10 };
  /** Nothing more comes from here on. */
  stands = false;
  /** How often somebody set the volume. */
  set = 0;
  /** Where the system decides on the volume. */
  volume_of_system: number | null = null;
  #volume = 1;
  #src = "";
  #at = 0;
  #since = 0;

  get src(): string {
    return this.#src;
  }
  set src(to: string) {
    this.#src = to;
    this.#at = 0;
    this.paused = true;
  }
  get volume(): number {
    return this.#volume;
  }
  set volume(to: number) {
    this.set += 1;
    this.#volume = to;
    const system = this.volume_of_system;
    if (system !== null) setTimeout(() => this.turns(system), 200);
  }
  /** The browser sets it by itself. */
  turns(to: number): void {
    this.#volume = to;
    this.dispatchEvent(new Event("volumechange"));
  }
  get currentTime(): number {
    if (this.paused || this.stands) return this.#at;
    return Math.min(this.length_s, this.#at + (performance.now() - this.#since) / 1_000);
  }
  set currentTime(to: number) {
    this.#at = to;
    this.#since = performance.now();
  }
  get ended(): boolean {
    return this.currentTime >= this.length_s;
  }
  play(): Promise<void> {
    this.plays += 1;
    if (this.ended) this.#at = 0;
    this.#since = performance.now();
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.#at = this.currentTime;
    this.paused = true;
  }
  stand(): void {
    this.#at = this.currentTime;
    this.stands = true;
  }
  load(): void {}
}

class Page extends EventTarget {
  readonly body = { append: () => {} };
  readonly createElement = (): Element => element;
}

let element: Element;
let page: Page;
let output: AudioOutput;
let reports: Report[];
const types = (): string[] => reports.map(({ type }) => type).filter((type) => type !== "time");
const load = (n = 1, url = FILE, duration_ms = 10_000): void =>
  output.do({ type: "load", n, url, offset_ms: 0, duration_ms, gain: 0.5 });
const says = (type: string): boolean => element.dispatchEvent(new Event(type));

function newWindow(): void {
  const events = new EventTarget();
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("dispatchEvent", events.dispatchEvent.bind(events));
}

async function open(): Promise<AudioOutput> {
  const made = createBrowserOutput();
  await vi.advanceTimersByTimeAsync(100);
  return made;
}

beforeEach(async () => {
  vi.useFakeTimers();
  element = new Element();
  page = new Page();
  reports = [];
  vi.stubGlobal("document", page);
  newWindow();
  vi.stubGlobal("navigator", { audioSession: { type: "auto" } });
  output = await open();
  output.listen((report) => reports.push(report));
});
afterEach(() => {
  dispatchEvent(new Event("pagehide"));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the page sleeps and comes back (PB-27)", () => {
  it("is music for an iPhone, or the ring switch would silence it", () => {
    expect(navigator).toMatchObject({ audioSession: { type: "playback" } });
  });

  it("stays awake without a file for as long as it takes", () => {
    output.do({ type: "play" });
    expect(element).toMatchObject({ paused: false, loop: true });
    load();
    expect(element.loop).toBe(false);
  });

  it.each(["visibilitychange", "resume"])("sees at %s what was missed", (event) => {
    load();
    output.do({ type: "play" });
    element.pause();
    expect(types()).toEqual([]);
    page.dispatchEvent(new Event(event));
    expect(types()).toEqual(["interrupted"]);
  });

  it("stops when it is frozen", () => {
    load();
    output.do({ type: "play" });
    page.dispatchEvent(new Event("freeze"));
    expect(element.paused).toBe(true);
    expect(types()).toEqual(["interrupted"]);
  });
});

describe("the end of a file (PB-31)", () => {
  it("is not its beginning, if somebody paused just there", () => {
    load();
    output.do({ type: "play" });
    vi.advanceTimersByTime(9_600);
    says("timeupdate");
    vi.advanceTimersByTime(450);
    // The browser has not said yet that it is over.
    output.do({ type: "pause" });
    vi.advanceTimersByTime(5_000);
    output.do({ type: "play" });
    expect(types()).toEqual(["ended"]);
    expect(element.plays).toBe(1);
  });

  it.each([
    [200, "ended"],
    [320, "failed"],
  ])("with %i ms missing it has %s, however late the browser says so", (missing, wanted) => {
    load();
    element.length_s = 10 - missing / 1_000;
    output.do({ type: "play" });
    for (let ms = 0; ms < 9_750; ms += 250) {
      if (!element.ended) says("timeupdate");
      vi.advanceTimersByTime(250);
    }
    vi.advanceTimersByTime(300);
    // Chrome then shows the place that the header promised.
    element.length_s = 10;
    element.currentTime = 10;
    says("ended");
    expect(types()).toEqual([wanted]);
  });
});

describe("a file of which nothing more comes (PB-31)", () => {
  it.each([700, 4_000])("is given up, also if somebody pauses every %i ms", (every) => {
    load();
    output.do({ type: "play" });
    vi.advanceTimersByTime(3_000);
    element.stand();
    let waited = 0;
    for (; waited < 30_000 && !types().includes("failed"); waited += every) {
      vi.advanceTimersByTime(every);
      output.do({ type: "pause" });
      output.do({ type: "play" });
    }
    expect(waited).toBeGreaterThan(13_000);
    expect(waited).toBeLessThan(20_000);
  });

  it("is not given up for a long pause", () => {
    load();
    output.do({ type: "play" });
    vi.advanceTimersByTime(3_000);
    output.do({ type: "pause" });
    vi.advanceTimersByTime(600_000);
    output.do({ type: "play" });
    vi.advanceTimersByTime(3_000);
    expect(types()).toEqual([]);
  });
});

describe("the volume (PB-28)", () => {
  it("is put back if the browser changes it", () => {
    load();
    output.do({ type: "play" });
    element.turns(0);
    expect(element.volume).toBe(0.5);
    output.do({ type: "gain", gain: 0.25 });
    element.turns(0.5);
    expect(element.volume).toBe(0.25);
  });

  it("is left alone where the page may not set it", async () => {
    // It takes the volume back only after it was tried out.
    element = new Element();
    element.volume_of_system = 1;
    output = await open();
    expect(output.can_set_volume).toBe(true);
    const { set } = element;
    load();
    output.do({ type: "play" });
    vi.advanceTimersByTime(60_000);
    expect(element.set - set).toBeLessThan(15);
  });

  it("is not set at all on an iPhone", async () => {
    element = new Element();
    const volume = vi.spyOn(element, "volume", "get").mockReturnValue(1);
    const phone = await open();
    expect(phone.can_set_volume).toBe(false);
    const { set } = element;
    // The listener presses the button at the side.
    volume.mockReturnValue(0.3);
    says("volumechange");
    expect(element.set).toBe(set);
  });
});

describe("another tab of the site (S86)", () => {
  /** The channel as this tab has it: what it said, and whether it can still be reached. */
  class Channel extends EventTarget {
    static all: Channel[] = [];
    said: unknown[] = [];
    isOpen = true;
    constructor() {
      super();
      Channel.all.push(this);
    }
    postMessage(turn: unknown): void {
      this.said.push(turn);
    }
    close(): void {
      this.isOpen = false;
    }
  }
  const channel = (): Channel => Channel.all.at(-1) as Channel;
  const other = (at: number): boolean =>
    channel().dispatchEvent(new MessageEvent("message", { data: { at, by: 0.5 } }));
  const LATER = 9e15;

  beforeEach(async () => {
    Channel.all = [];
    vi.stubGlobal("BroadcastChannel", Channel);
    dispatchEvent(new Event("pagehide"));
    newWindow();
    element = new Element();
    output = await open();
    output.listen((report) => reports.push(report));
    load();
    output.do({ type: "play" });
  });

  it("is told once for a turn, not for each file", () => {
    load(2, NEXT);
    output.do({ type: "play" });
    expect(channel().said).toHaveLength(1);
    output.do({ type: "pause" });
    output.do({ type: "play" });
    expect(channel().said).toHaveLength(2);
  });

  it("stops this one like a call", () => {
    other(LATER);
    expect(element.paused).toBe(true);
    expect(types()).toEqual(["interrupted"]);
  });

  it("is left alone by one that rests", () => {
    output.do({ type: "pause" });
    other(1);
    other(LATER);
    expect(channel().said).toHaveLength(1);
    expect(types()).toEqual([]);
  });

  it("does not reach a page that was left, until it comes back", () => {
    dispatchEvent(new Event("pagehide"));
    expect(Channel.all.map(({ isOpen }) => isOpen)).toEqual([false]);
    dispatchEvent(new Event("pageshow"));
    expect(Channel.all.map(({ isOpen }) => isOpen)).toEqual([false, true]);
  });
});

describe("the next file (S85)", () => {
  interface Asked {
    url: string;
    signal: AbortSignal;
    answer: (response: Response) => void;
  }
  let asked: Asked[];
  beforeEach(() => {
    asked = [];
    vi.stubGlobal("fetch", (url: string, { signal }: { signal: AbortSignal }) => {
      const { promise, resolve } = Promise.withResolvers<Response>();
      asked.push({ url, signal, answer: resolve });
      return promise;
    });
    load();
    output.do({ type: "play" });
  });
  const name = (url: string): void => {
    output.do({ type: "prepare", url });
    says("timeupdate");
  };
  const file = (bytes: number, headers = {}): Response =>
    new Response(new Uint8Array(bytes), { headers });

  it("comes from memory", async () => {
    name(NEXT);
    asked[0]?.answer(file(1_000_000));
    await vi.advanceTimersByTimeAsync(0);
    load(2, NEXT);
    expect(element.src).toMatch(/^blob:/);
  });

  it.each([
    ["by its header", { "Content-Length": "1000001" }, 10],
    ["without a header", {}, 1_000_001],
  ])("comes from its address if it is big, %s", async (_, headers, bytes) => {
    name(NEXT);
    asked[0]?.answer(file(bytes, headers));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[0]?.signal.aborted).toBe(true);
    for (let s = 0; s < 9; s++) {
      vi.advanceTimersByTime(1_000);
      says("timeupdate");
    }
    // It is not asked for in vain again and again.
    expect(asked).toHaveLength(1);
    load(2, NEXT);
    expect(element.src).toBe(NEXT);
  });

  it("is no longer fetched when somebody has gone on", () => {
    for (let tap = 2; tap < 12; tap++) name(`https://files.example/${tap}.mp3`);
    expect(asked).toHaveLength(10);
    expect(asked.filter(({ signal }) => !signal.aborted)).toHaveLength(1);
    load(12, asked.at(-1)?.url);
    expect(asked.filter(({ signal }) => !signal.aborted)).toHaveLength(0);
  });

  it("is asked for three times at most", async () => {
    element.length_s = 100;
    name(NEXT);
    for (let s = 0; s < 60; s++) {
      asked.at(-1)?.answer(new Response("", { status: 404 }));
      await vi.advanceTimersByTimeAsync(1_000);
      says("timeupdate");
    }
    expect(asked).toHaveLength(3);
  });
});
