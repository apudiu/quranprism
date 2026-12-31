import { createBrowserOutput, createLockScreen } from "../src/browser";
import { createPlayer } from "../src/index";
import type { Setup, SurahAnswer, View } from "../src/index";

/** What a test can reach from outside. The buttons are pressed as a listener presses them. */
export interface BenchPage {
  send: ReturnType<typeof createPlayer>["send"];
  view: () => View;
  /** Every change of what the page shows. */
  shown: { at: number; status: View["status"]; playing: boolean; of: string | null }[];
  setupOf: typeof setupOf;
}

const LINES = "qp.bench.lines";
/** Where the last position is kept, as the web app will keep it. */
const POSITION = "qp.bench.position";
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Each language has one Reciter, who is called like the language. */
function setupOf(
  languages: string[],
  [surah_from, ayah_from, surah_to, ayah_to]: [number, number, number, number],
  [pause_language_ms, pause_passage_ms]: [number, number],
): Setup {
  const reciters: Setup["reciters"] = {};
  for (let surah = 1; surah <= 114; surah++)
    reciters[surah] = Object.fromEntries(languages.map((language) => [language, language]));
  return {
    items: [{ surah_from, ayah_from, surah_to, ayah_to }],
    layers: languages.map((language) => ({ language, volume_pct: 100 })),
    reciters,
    pause_language_ms,
    pause_passage_ms,
  };
}

const SETUPS: Record<string, Setup> = {
  "Three languages, no pauses": setupOf(["ar", "en", "fr"], [105, 1, 114, 6], [0, 0]),
  "Three languages, pauses of half a second": setupOf(
    ["ar", "en", "fr"],
    [105, 1, 114, 6],
    [500, 500],
  ),
  "Three languages, pauses of ten seconds": setupOf(
    ["ar", "en", "fr"],
    [105, 1, 114, 6],
    [10_000, 10_000],
  ),
  "One language, no pauses": setupOf(["ar"], [105, 1, 114, 6], [0, 0]),
  "Two long tones of three minutes": setupOf(["ar"], [103, 1, 103, 3], [0, 0]),
};

function line(text: string): void {
  const said = `${new Date().toTimeString().slice(0, 8)} ${document.visibilityState === "hidden" ? "(hidden) " : ""}${text}`;
  const all = `${said}\n${localStorage.getItem(LINES) ?? ""}`.slice(0, 20_000);
  localStorage.setItem(LINES, all);
  byId("lines").textContent = all;
  // The page may be put to sleep: what was said until then is on the computer.
  void fetch("/line", { method: "POST", body: said, keepalive: true }).catch(() => {});
}

const nameOf = ({ surah, reading }: View): string | null =>
  reading &&
  `${reading.reciter.language}/${surah}/${reading.track.ayah_from}-${reading.track.ayah_to}`;

const output = await createBrowserOutput();
const shown: BenchPage["shown"] = [];
const player = createPlayer({
  output,
  async ask({ surah, language }) {
    const ms = new URLSearchParams(location.search).get("ms");
    const answer = await fetch(`/api/${language}/${surah}${ms ? `?ms=${ms}` : ""}`, {
      signal: AbortSignal.timeout(20_000),
    });
    return (await answer.json()) as SurahAnswer;
  },
  write: ({ position }) => localStorage.setItem(POSITION, JSON.stringify(position)),
  now: () => Date.now(),
  changed: show,
  report: (error) => line(`FAULT ${String(error)}`),
  volume: 100,
});
const lock = createLockScreen({
  send: player.send,
  words: ({ surah, reading }) =>
    reading && {
      title: `${surah}:${reading.track.ayah_from}`,
      artist: reading.reciter.name ?? "",
      album: `Test tones, ${reading.reciter.language}`,
    },
  icons: [{ src: "/icon.png", sizes: "180x180", type: "image/png" }],
});

function show(view: View): void {
  lock.show(view);
  const { status, playing, trouble, missing } = view;
  const of = nameOf(view);
  const last = shown.at(-1);
  byId("now").textContent = `${of ?? ""} ${status} ${Math.round(view.file_ms?.at ?? 0)} ms`;
  if (last?.status === status && last.of === of && last.playing === playing) return;
  shown.push({ at: performance.now(), status, playing, of });
  line(
    [status, of, trouble && `trouble: ${trouble.kind}`, missing.length > 0 && "language missing"]
      .filter(Boolean)
      .join(" "),
  );
}

for (const type of ["play", "pause", "previous", "next"] as const)
  byId(type).addEventListener("click", () => player.send({ type }));
byId("clear").addEventListener("click", () => {
  localStorage.removeItem(LINES);
  byId("lines").textContent = "";
});
const choice = byId<HTMLSelectElement>("setup");
choice.append(...Object.keys(SETUPS).map((name) => new Option(name)));
choice.addEventListener("change", () => {
  player.send({ type: "pause" });
  const setup = SETUPS[choice.value];
  if (setup) player.send({ type: "open", setup });
});

byId("lines").textContent = localStorage.getItem(LINES);
byId("about").textContent = [
  output.can_set_volume ? "This page may set the volume." : "This page may not set the volume.",
  `Installed: ${matchMedia("(display-mode: standalone)").matches ? "yes" : "no"}.`,
  navigator.userAgent,
].join(" ");
line(`opened. ${byId("about").textContent}`);

// How long nothing is heard between two sounds, silences not counted.
const audio = document.querySelector("audio") as HTMLAudioElement;
let ended = 0;
audio.addEventListener("ended", () => (ended = performance.now()));
audio.addEventListener("playing", () => {
  if (ended > 0) line(`gap ${Math.round(performance.now() - ended)} ms`);
  ended = 0;
});
document.addEventListener("visibilitychange", () => line(document.visibilityState));
addEventListener("online", () => player.send({ type: "online" }));

const first = Object.values(SETUPS)[0];
if (first && !location.search.includes("empty")) player.send({ type: "open", setup: first });
(window as unknown as { bench: BenchPage }).bench = {
  send: player.send,
  view: player.view,
  shown,
  setupOf,
};
