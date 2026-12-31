// A tab that nobody looks at, for twenty seconds or, with MINUTES=5, as long as that takes.
// Playwright tells each of its pages that it is in front, so this one goes without it.
// WebKit for Linux cannot be brought to the back: there only a real iPhone can tell (OQ-20).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ayahsOf } from "../src/index";
import { openEars, until, type Ears } from "./ears";
import { CHROME, KINDS } from "./listener";
import { openBench, pitchOf, type Bench } from "./server";
import { makeTones, type Tones } from "./tones";

const LONG_MS = Number(process.env.MINUTES ?? 1 / 3) * 60_000;
const LANGUAGES = ["ar", "en", "fr"];

let around: { ears: Ears; tones: Tones; folder: string };
beforeAll(async () => {
  if (!KINDS.includes("Chrome")) return;
  const folder = await mkdtemp(join(tmpdir(), "qp-chrome-"));
  around = { ears: await openEars(), tones: await makeTones(), folder };
}, 30_000);
afterAll(async () => {
  await around?.ears.close();
  await around?.tones.close();
  await rm(around?.folder ?? "", { recursive: true, force: true });
});

interface Tab {
  id: string;
  webSocketDebuggerUrl: string;
}

async function openChrome(): Promise<{
  open: (address: string) => Promise<Tab>;
  run: (tab: Tab, script: string) => Promise<unknown>;
  close: () => Promise<void>;
}> {
  const chrome = Bun.spawn(
    [
      ...[CHROME, "--headless=new", "--remote-debugging-port=0", "--no-first-run"],
      ...[`--user-data-dir=${around.folder}`, "--autoplay-policy=user-gesture-required"],
      "about:blank",
    ],
    { env: around.ears.env, stdout: "ignore", stderr: "ignore" },
  );
  const says = Bun.file(join(around.folder, "DevToolsActivePort"));
  await until(() => says.exists(), "Chrome");
  const base = `http://127.0.0.1:${(await says.text()).split("\n")[0]}`;
  return {
    async open(address) {
      const answer = await fetch(`${base}/json/new?${address}`, { method: "PUT" });
      return (await answer.json()) as Tab;
    },
    run: (tab, expression) =>
      new Promise((done, fail) => {
        const line = new WebSocket(tab.webSocketDebuggerUrl);
        const params = { expression, userGesture: true, awaitPromise: true, returnByValue: true };
        line.onopen = () =>
          line.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params }));
        line.onerror = () => fail(new Error("Chrome does not answer"));
        line.onmessage = ({ data }) => {
          const { result } = JSON.parse(String(data)) as {
            result: { result: { value: unknown } };
          };
          done(result.result.value);
          line.close();
        };
      }),
    async close() {
      chrome.kill();
      await chrome.exited;
    },
  };
}

/** Every file from the start of a Surah on, as the PRD has it. */
function* files(surah: number): Generator<string> {
  for (let ayah = 0; ayah <= ayahsOf(surah); ayah++)
    for (const language of LANGUAGES) yield `${language}/${surah}/${ayah}-${ayah}`;
  yield* files(surah + 1);
}

test.if(KINDS.includes("Chrome"))(
  "Chrome > goes on in a tab that nobody looks at (PB-27)",
  async () => {
    const bench: Bench = await openBench({ tones: around.tones, file_ms: 2_500 });
    const chrome = await openChrome();
    try {
      const tab = await chrome.open(`${bench.origin}/?empty`);
      await until(async () => (await chrome.run(tab, `"bench" in window`)) === true, "the page");
      await chrome.run(
        tab,
        `bench.send({ type: "open", setup: bench.setupOf(${JSON.stringify(LANGUAGES)}, [105, 1, 113, 5], [500, 10000]) });
         document.getElementById("play").click();`,
      );
      // A tab that goes to the back before it ever played gets no sound file from Chrome.
      await until(
        async () => (await chrome.run(tab, "bench.view().status")) === "playing",
        "the first sound",
      );
      await chrome.open(`${bench.origin}/away`);
      await until(
        async () => (await chrome.run(tab, "document.visibilityState")) === "hidden",
        "the back",
      );
      await Bun.sleep(LONG_MS);
      expect(await chrome.run(tab, "document.visibilityState")).toBe("hidden");
      expect(await chrome.run(tab, "bench.view().playing")).toBe(true);

      const heard = await around.ears.heard();
      // Three files of 2.5 s, two short pauses and a long one take 18.5 s.
      expect(heard.length).toBeGreaterThanOrEqual(Math.floor(LONG_MS / 19_000) * 3);
      const wanted = files(105);
      expect(heard.map(({ pitch }) => pitch)).toEqual(
        heard.map(() => pitchOf(wanted.next().value as string)),
      );
      const gaps = heard.slice(1).map((next, at) => {
        const last = heard[at] as (typeof heard)[number];
        return Math.round(next.at_ms - last.at_ms - last.length_ms);
      });
      gaps.forEach((gap, at) => {
        const pause = at % LANGUAGES.length === 2 ? 10_000 : 500;
        expect(gap).toBeGreaterThan(pause - 50);
        expect(gap).toBeLessThan(pause + 700);
      });
    } finally {
      await chrome.close();
      await bench.close();
    }
  },
  LONG_MS + 60_000,
);
