// The server as it runs live, asked as a browser and the CDN ask it. It is built first.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

const HOME = join(import.meta.dir, "..");
const LANGUAGES = ["en", "fr", "zh-Hans", "fa", "bn"];
const PORT = 20_000 + Math.floor(Math.random() * 10_000);
const API = "http://internal-api.example:3000";

let server: Bun.Subprocess;

const ask = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${PORT}${path}`, {
    ...init,
    headers: { "Accept-Encoding": "identity", ...headers },
    redirect: "manual",
  });
const textOf = async (path: string, headers?: Record<string, string>) =>
  (await ask(path, headers)).text();
/** What a page says, without what is only for the machine. */
const wordsOf = (html: string) =>
  html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
const heading = (html: string) => /<h1[^>]*>(?:<bdi>)?([^<]*)/.exec(html)?.[1];

const start = (env: Record<string, string>) =>
  Bun.spawn(["bun", "--bun", "dist/server/node.js"], {
    cwd: HOME,
    env: { PATH: process.env.PATH, NODE_ENV: "production", PORT: `${PORT}`, ...env },
    stdout: "ignore",
    stderr: "pipe",
  });

beforeAll(async () => {
  const build = Bun.spawn(["bun", "run", "build"], {
    cwd: HOME,
    // Not "test", which is what this runs in: vite would build something else.
    env: { ...process.env, NODE_ENV: "production" },
    stdout: "ignore",
    stderr: "pipe",
  });
  if ((await build.exited) !== 0) throw new Error(await new Response(build.stderr).text());
  server = start({
    APP_BASE_URL: "https://web.example",
    API_ORIGIN: API,
    COUNTRY_HEADER: "CF-IPCountry",
    MEDIA_ORIGINS: "https://media.example",
  });
  for (let tries = 0; tries < 100; tries++) {
    if (await ask("/hc").catch(() => undefined)) return;
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}, 180_000);

afterAll(() => server?.kill("SIGKILL"));

test("is healthy, and nobody keeps that", async () => {
  const answer = await ask("/hc");
  expect(answer.status).toBe(200);
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
});

test("does not start without the address of the API", async () => {
  const other = start({ APP_BASE_URL: "https://web.example", PORT: `${PORT + 1}` });
  const answer = fetch(`http://127.0.0.1:${PORT + 1}/hc`).then(
    () => "it answers",
    () => "it does not",
  );
  expect(await Promise.race([other.exited, Bun.sleep(5_000)])).toBeGreaterThan(0);
  expect(await answer).toBe("it does not");
  expect(await new Response(other.stderr).text()).toContain("API_ORIGIN is missing");
});

// Before the others: the first page in a language is made with what the server has only just read.
test("says the page in every language, whichever is asked for first (LOC-5)", async () => {
  const said = new Set<string | undefined>();
  for (const language of LANGUAGES) {
    const html = await textOf(`/${language}`);
    expect(html).toStartWith("<!DOCTYPE html>");
    const root = /<html[^>]*>/.exec(html)![0];
    expect(root).toContain(`lang="${language}"`);
    expect(root).toContain(`dir="${language === "fa" ? "rtl" : "ltr"}"`);
    expect(heading(html)!.length).toBeGreaterThan(5);
    said.add(heading(html));
    expect(html).toContain("الفاتحة");
    expect(html.match(/<li[^>]*>/g)!.length).toBeGreaterThan(114);
  }
  expect(said.size).toBe(LANGUAGES.length);
});

test("keeps languages apart that are asked for at once", async () => {
  const pages = await Promise.all(
    Array.from({ length: 40 }, async (_, n) => {
      const language = LANGUAGES[n % LANGUAGES.length]!;
      return [language, await textOf(`/${language}/search?q=2`)] as const;
    }),
  );
  const headings = new Map<string, Set<string | undefined>>();
  for (const [language, html] of pages) {
    expect(html).toContain(`<html _hk=0 lang="${language}"`);
    headings.set(language, (headings.get(language) ?? new Set()).add(heading(html)));
  }
  for (const each of headings.values()) expect(each.size).toBe(1);
});

test("gives everybody the same page, whoever they are", async () => {
  // The numbers of one render may differ from the next; what is said and loaded may not.
  const same = (html: string) => html.replace(/\b_hk="?\w+"?/g, "");
  const plain = await ask("/en");
  const known = await ask("/en", {
    Cookie: "qp_refresh=secret; language=fa",
    "Accept-Language": "fa",
    Authorization: "Bearer secret",
    "User-Agent": "somebody else",
  });
  expect(same(await known.text())).toBe(same(await plain.text()));
  expect(known.headers.get("Vary")).toBe("Accept-Encoding");
  expect(known.headers.get("Set-Cookie")).toBeNull();
  expect(known.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  // The CDN keeps it for a minute (S35).
  expect(known.headers.get("CDN-Cache-Control")).toBe("public, max-age=60");
});

test("names every script inside a page by its sum, and lets no other run", async () => {
  for (const path of ["/en", "/fa/search?q=2", "/fr/nothing", "/", "/en/offline"]) {
    const answer = await ask(path);
    const rules = answer.headers.get("Content-Security-Policy")!;
    const html = await answer.text();
    const inside = [...html.matchAll(/<(script|style)([^>]*)>([\s\S]*?)<\/\1>/g)].filter(
      ([, , attributes, text]) => text && !/type="application/.test(attributes!),
    );
    expect(inside.length).toBeGreaterThan(0);
    for (const [, tag, , text] of inside) {
      const sum = createHash("sha256").update(text!).digest("base64");
      const rule = rules.split("; ").find((one) => one.startsWith(`${tag}-src`));
      expect(rule, `${path}: ${text!.slice(0, 60)}`).toContain(`'sha256-${sum}'`);
    }
    expect(rules).not.toContain("unsafe");
    expect(rules).toContain("media-src 'self' blob: https://media.example");
    // One in a kept page would be the same for everybody.
    expect(html).not.toMatch(/\snonce=/);
    expect(html).not.toMatch(/\son\w+="/);
    expect(html).not.toMatch(/\sstyle="/);
  }
});

test("says nothing about where somebody was, and is never another type", async () => {
  for (const path of ["/en", "/", "/hc", "/en/nothing", "/fr/", "/nothing.js"]) {
    const { headers } = await ask(path);
    expect(headers.get("Referrer-Policy"), path).toBe("no-referrer");
    expect(headers.get("X-Content-Type-Options"), path).toBe("nosniff");
  }
});

test("answers with the right status", async () => {
  expect((await ask("/en/nothing")).status).toBe(404);
  expect((await ask("/nothing")).status).toBe(404);
  expect((await ask("/de")).status).toBe(404);
  // A page in the place of a script of the last release would break the app that asks for it.
  const old = await ask("/assets/index-old.js");
  expect(old.status).toBe(404);
  expect(await old.text()).toBe("");
  expect((await ask("/en", {}, { method: "POST" })).status).toBe(405);
  const head = await ask("/en", {}, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
});

test("leads to the one address of a page", async () => {
  for (const [from, to] of [
    ["/en/", "/en"],
    ["/zh/search?q=2", "/zh-Hans/search?q=2"],
    ["/EN/search", "/en/search"],
  ]) {
    const answer = await ask(from!);
    expect(answer.status).toBe(308);
    expect(answer.headers.get("Location")).toBe(to!);
  }
});

test("tells a search engine of all languages, and of no page that is not for it", async () => {
  const html = await textOf("/fr");
  expect(html).toMatch(/<link rel="canonical" href="https:\/\/web\.example\/fr"/);
  for (const [language, path] of [
    ...LANGUAGES.map((one) => [one, `/${one}`]),
    ["x-default", "/"],
  ]) {
    expect(html).toContain(`hreflang="${language}" href="https://web.example${path}"`);
  }
  for (const path of ["/fr/search?q=vache", "/fr/nothing"]) {
    const other = await textOf(path);
    expect(other).toMatch(/<meta name="robots" content="noindex"/);
    expect(other).not.toContain("canonical");
  }
});

test("lets whoever has no script choose a language, and find a Surah", async () => {
  const chooser = await textOf("/search?q=2&b=%22%3E");
  for (const language of LANGUAGES) {
    expect(chooser).toContain(`href="/${language}/search?q=2&#38;b=%22%3E"`);
  }
  const html = await textOf("/en/search?q=2%3A255");
  expect(html).toMatch(/<form[^>]*action="\/en\/search"[^>]*method="get"/);
  expect(wordsOf(html)).toContain("1 Surah");
  expect(wordsOf(html)).toContain("Al-Baqarah");
  for (const language of LANGUAGES) expect(html).toContain(`href="/${language}/search?q=2%3A255"`);
});

test("writes what was typed as text", async () => {
  const html = await textOf(`/en/search?q=${encodeURIComponent('"><script>alert(1)</script>')}`);
  expect(html).not.toContain("<script>alert(1)");
});

test("sends a page small, and once", async () => {
  const plain = await textOf("/en");
  for (const [encoding, open] of [
    ["br", Bun.gunzipSync],
    ["gzip", Bun.gunzipSync],
  ] as const) {
    const answer = await fetch(`http://127.0.0.1:${PORT}/en`, {
      headers: { "Accept-Encoding": encoding },
      decompress: false,
    });
    expect(answer.headers.get("Content-Encoding")).toBe(encoding);
    const bytes = await answer.bytes();
    expect(bytes.length).toBeLessThan(plain.length / 4);
    if (encoding === "gzip") expect(new TextDecoder().decode(open(bytes))).toContain("Al-Fatihah");
  }
  const refused = await ask("/en", { "Accept-Encoding": "br;q=0, gzip;q=0" });
  expect(refused.headers.get("Content-Encoding")).toBeNull();
  const { headers } = await ask("/");
  const again = await ask("/", { "If-None-Match": headers.get("ETag")! });
  expect(again.status).toBe(304);
  expect(await again.text()).toBe("");
});

/** The files that a browser loads for a page, without fonts. */
const filesOf = (html: string) => [
  ...new Set(
    [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(([, url]) => url!),
  ),
];

test("the first page weighs less than 120 kB", async () => {
  const size = async (path: string) => {
    const answer = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      headers: { "Accept-Encoding": "br" },
      decompress: false,
    });
    expect(answer.status, path).toBe(200);
    return (await answer.bytes()).length;
  };
  const sizes = await Promise.all(["/en", ...filesOf(await textOf("/en"))].map(size));
  const total = sizes.reduce((sum, one) => sum + one, 0);
  console.log(`/en weighs ${(total / 1000).toFixed(1)} kB in ${sizes.length} files`);
  expect(total).toBeLessThan(120_000);
});

test("loads the texts of the page beside the app, in one language alone", async () => {
  const html = await textOf("/fa");
  const texts = [
    ...html.matchAll(/<link rel="modulepreload" href="([^"]+)" data-texts="([^"]+)"/g),
  ];
  expect(texts.map(([, , file]) => file!).sort()).toEqual([
    "/src/lib/i18n/messages.fa.ts",
    "/src/modules/listening/home/messages.fa.ts",
  ]);
  for (const [, url] of texts) expect((await ask(url!)).status).toBe(200);
});

test("keeps the stand-in and where the API is out of what a browser gets", async () => {
  for (const file of new Bun.Glob("**/*.js").scanSync(join(HOME, "dist/client"))) {
    const code = await Bun.file(join(HOME, "dist/client", file)).text();
    expect(code, file).not.toContain("الفاتحة");
    expect(code, file).not.toContain("API_ORIGIN");
  }
  for (const path of ["/en", "/en/nothing", "/"]) {
    expect(await textOf(path)).not.toContain("internal-api");
  }
});

test("can be installed, as one app in the language of the page (LSN-13)", async () => {
  for (const language of LANGUAGES) {
    const path = `/${language}/app.webmanifest`;
    expect(await textOf(`/${language}`)).toContain(`<link rel="manifest" href="${path}">`);
    const answer = await ask(path);
    expect(answer.headers.get("Content-Type")).toBe("application/manifest+json");
    const app = (await answer.json()) as {
      id: string;
      start_url: string;
      lang: string;
      icons: { src: string }[];
    };
    expect(app).toMatchObject({ id: "/", start_url: `/${language}`, lang: language });
    for (const { src } of app.icons) expect((await ask(src)).status, src).toBe(200);
  }
});

test("the page for no connection stands alone", async () => {
  for (const language of LANGUAGES) {
    const answer = await ask(`/${language}/offline`);
    expect(answer.status).toBe(200);
    expect(await answer.text()).not.toMatch(/(?:src|href)="\/assets/);
  }
  expect(existsSync(join(HOME, "dist/client/sw.js"))).toBe(true);
});
