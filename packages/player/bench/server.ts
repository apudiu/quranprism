// A page with the real player, an API that is made up, and tones in the place of voices.
//   bun bench/server.ts        and open what it prints, from a phone in the same network too
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

import { fakeAnswer } from "../src/testing";
import { makeTones, PITCHES, type Sound, type Tones } from "./tones";

/** What is wrong with a file, and how many times. */
export interface Fault {
  /**
   * `cut`: the line breaks in the middle. `short`: the file itself lacks its second half.
   * `stalls`: nothing more comes. `slow`: so many bytes in a second.
   */
  kind: "missing" | "cut" | "short" | "stalls" | "slow";
  times?: number;
  bytes_per_s?: number;
}

export interface Bench {
  origin: string;
  /** By the name of the file, such as `en/112/2-2`. */
  faults: Map<string, Fault>;
  /** A slow line: how long until a file begins to come, and how fast it does. */
  line: { wait_ms: number; bytes_per_s: number } | null;
  /** What was asked for, in order, and when. */
  asked: string[];
  asked_at: number[];
  /** What the page wrote down, for a phone that nobody can look into. */
  lines: string[];
  close: () => Promise<void>;
}

const LANGUAGES = ["ar", "en", "fr"];
/** Ayahs that a translation joined, by language. */
const JOINED: Record<string, { from: number; to: number }[]> = { "en/114": [{ from: 2, to: 4 }] };
const NAME = /^\/sound\/((\w+)\/(\d+)\/(\d+)-(\d+))\.mp3$/;

/** Within a Surah of up to seven Ayahs each file has a pitch of its own. */
export const pitchOf = (name: string): number => {
  const [language = "", , ayahs = "0"] = name.split("/");
  return (LANGUAGES.indexOf(language) * 8 + (Number.parseInt(ayahs, 10) % 8)) % PITCHES;
};

let code: Promise<string | undefined> | undefined;
const script = (): typeof code =>
  (code ??= Bun.build({ entrypoints: [join(import.meta.dir, "page.ts")] }).then(({ outputs }) =>
    outputs[0]?.text(),
  ));

export async function openBench({
  tones,
  port = 0,
  hostname = "127.0.0.1",
  file_ms = 700,
  /** Files that are not as long as the others, by their name. */
  special = {},
  /** The tones come from an origin of their own, as they will from the bucket. */
  isApart = true,
}: {
  tones: Tones;
  port?: number;
  hostname?: string;
  file_ms?: number;
  special?: Record<string, Sound>;
  isApart?: boolean;
}): Promise<Bench> {
  const html = Bun.file(join(import.meta.dir, "page.html"));
  const icons = join(import.meta.dir, "../../../apps/web/public/icons");
  // A long one takes a moment to make, and that would count as a gap.
  await Promise.all(Object.entries(special).map(([name, one]) => tones.tone(pitchOf(name), one)));
  const faults = new Map<string, Fault>();
  const asked: string[] = [];
  const asked_at: number[] = [];
  const lines: string[] = [];

  function answer(url: URL): Response {
    const [, , language = "", surah = "0"] = url.pathname.split("/");
    const length = Number(url.searchParams.get("ms") ?? file_ms);
    const made = fakeAnswer({
      surah: Number(surah),
      language,
      slug: language,
      joined: JOINED[`${language}/${surah}`] ?? [],
      // The second language is louder than it should be, and has to be turned down by half.
      loudness_lufs: language === "en" ? -20 + 20 * Math.log10(2) : -20,
      duration_ms: (from, to) =>
        special[`${language}/${surah}/${from}-${to}`]?.ms ?? length * (to - from + 1),
    });
    const host = bucket ? `http://127.0.0.1:${bucket.port}` : url.origin;
    const at = <T extends { ayah_from: number; ayah_to: number }>(track: T): T => ({
      ...track,
      url: `${host}/sound/${language}/${surah}/${track.ayah_from}-${track.ayah_to}.mp3?ms=${length}`,
    });
    return Response.json({
      ...made,
      bismillah: made.bismillah && at(made.bismillah),
      tracks: made.tracks.map(at),
    });
  }

  async function sound(request: Request, url: URL, name: string): Promise<Response> {
    const range = request.headers.get("Range");
    asked.push(name);
    asked_at.push(performance.now());
    const [, , ayahs = ""] = name.split("/");
    const [from = 0, to = 0] = ayahs.split("-").map(Number);
    const length = Number(url.searchParams.get("ms") ?? file_ms) * (to - from + 1);
    let file = await tones.tone(pitchOf(name), special[name] ?? { ms: length });

    const fault = faults.get(name);
    if (fault?.times !== undefined && --fault.times <= 0) faults.delete(name);
    if (fault?.kind === "missing") return new Response("", { status: 404 });
    if (fault?.kind === "short") file = file.slice(0, file.length * 0.5);

    const [start = 0, end = file.length - 1] = (range?.replace("bytes=", "").split("-") ?? [])
      .filter(Boolean)
      .map(Number);
    const piece = file.slice(start, end + 1);
    const headers = {
      "Content-Type": "audio/mpeg",
      "Content-Length": `${piece.length}`,
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "bytes",
      "Cache-Control": fault ? "no-store" : "public, max-age=31536000, immutable",
      ...(range && {
        "Content-Range": `bytes ${start}-${start + piece.length - 1}/${file.length}`,
      }),
    };
    const status = range ? 206 : 200;
    if (bench.line) {
      const { wait_ms, bytes_per_s } = bench.line;
      await Bun.sleep(wait_ms);
      return new Response(trickle(piece, { kind: "slow", bytes_per_s }), { status, headers });
    }
    if (!fault || fault.kind === "short") return new Response(piece, { status, headers });
    return new Response(trickle(piece, fault), { status, headers });
  }

  async function other(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return answer(url);
    const name = NAME.exec(url.pathname)?.[1];
    return name ? sound(request, url, name) : new Response("", { status: 404 });
  }

  // A line that breaks is what a test asked for.
  const error = (): Response => new Response("", { status: 500 });
  const bucket = isApart ? await openBucket(other) : null;
  const server = Bun.serve({
    port,
    hostname,
    idleTimeout: 120,
    routes: {
      "/": () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
      "/away": () =>
        new Response("<title>away</title>", { headers: { "Content-Type": "text/html" } }),
      "/page.js": async () =>
        new Response(await script(), { headers: { "Content-Type": "text/javascript" } }),
      "/icon.png": () => new Response(Bun.file(join(icons, "apple-180.png"))),
      "/line": async (request) => {
        const line = await request.text();
        lines.push(line);
        if (import.meta.main) console.log(line);
        return new Response();
      },
    },
    fetch: other,
    error,
  });
  const bench: Bench = {
    origin: `http://127.0.0.1:${server.port}`,
    faults,
    asked,
    asked_at,
    lines,
    line: null,
    async close() {
      await server.stop(true);
      bucket?.close();
    },
  };
  return bench;
}

/**
 * `Bun.serve` leaves out the length of an answer that comes in pieces. A real bucket says it, and
 * without it WebKit cannot jump.
 */
async function openBucket(
  answer: (request: Request) => Promise<Response>,
): Promise<{ port: number; close: () => void }> {
  const server = createServer((request, response) => {
    const { range } = request.headers;
    const asked = new Request(`http://127.0.0.1${request.url}`, {
      headers: range === undefined ? {} : { Range: range },
    });
    void answer(asked)
      .then(async ({ status, headers, body }) => {
        response.writeHead(status, Object.fromEntries(headers));
        response.flushHeaders();
        for await (const piece of body ?? []) {
          if (response.destroyed) return;
          response.write(piece);
        }
        response.end();
      })
      // A line that breaks is what a test asked for.
      .catch(() => response.destroy());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

function trickle(bytes: Uint8Array, { kind, bytes_per_s = 0 }: Fault): ReadableStream<Uint8Array> {
  const PARTS = 10;
  let at = 0;
  return new ReadableStream({
    async pull(controller) {
      if (kind === "slow") {
        const size = bytes_per_s / PARTS;
        await Bun.sleep(1_000 / PARTS);
        controller.enqueue(bytes.slice(at, at + size));
        at += size;
        if (at >= bytes.length) controller.close();
        return;
      }
      if (at === 0) {
        at = Math.floor(bytes.length / 2);
        controller.enqueue(bytes.slice(0, at));
        return;
      }
      if (kind === "stalls") return new Promise(() => {});
      await Bun.sleep(50);
      controller.error(new Error("the line broke"));
    },
  });
}

if (import.meta.main) {
  const { origin } = await openBench({
    tones: await makeTones(),
    port: 8790,
    hostname: "0.0.0.0",
    file_ms: 4_000,
    // Three minutes are some 3 MB. It rises so much that an ear knows its beginning from its end.
    special: Object.fromEntries(
      ["1-1", "2-2"].map((ayah) => [
        `ar/103/${ayah}`,
        { ms: 180_000, kbps: 128, rise_hz: 400 } satisfies Sound,
      ]),
    ),
    isApart: false,
  });
  const { port } = new URL(origin);
  console.log(`On this machine: ${origin}`);
  for (const addresses of Object.values(networkInterfaces()))
    for (const { address, family, internal } of addresses ?? [])
      if (family === "IPv4" && !internal) console.log(`From a phone:    http://${address}:${port}`);
}
