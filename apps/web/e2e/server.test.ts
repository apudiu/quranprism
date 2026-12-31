// The server as it runs live, asked as a browser and the CDN ask it. The script "test" builds it first.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { HOME, LANGUAGES, spawn, startServer, type Running } from "./run";

let web: Running;
const ask: Running["ask"] = (...given) => web.ask(...given);
const textOf: Running["textOf"] = (...given) => web.textOf(...given);
/** What a page says, without what is only for the machine. */
const wordsOf = (html: string) =>
  html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
/** The files that a page names for the browser to load, without fonts. */
const filesOf = (html: string) => [
  ...new Set(
    [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(([, url]) => url!),
  ),
];
const heading = (html: string) => /<h1[^>]*>(?:<bdi>)?([^<]*)/.exec(html)?.[1];

beforeAll(async () => {
  web = await startServer();
}, 30_000);
afterAll(() => web?.stop());

test("is healthy, and nobody keeps that", async () => {
  const answer = await ask("/hc");
  expect(answer.status).toBe(200);
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
});

test("does not start without the address of the API", async () => {
  const other = spawn("dist", { APP_BASE_URL: "https://web.example", PORT: `${web.port + 1}` });
  const answer = fetch(`http://127.0.0.1:${web.port + 1}/hc`).then(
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
  for (const path of ["/en", "/", "/search?q=2", "/en/search", "/en/offline"]) {
    // The first page after a start also loads the code of the page, and is written differently.
    await ask(path);
    const plain = await ask(path);
    const known = await ask(path, {
      Cookie: "qp_refresh=secret; language=fa",
      "Accept-Language": "fa",
      Authorization: "Bearer secret",
      "User-Agent": "somebody else",
    });
    expect(known.status).toBe(plain.status);
    expect(same(await known.text()), path).toBe(same(await plain.text()));
    expect(known.headers.get("Vary")).toBe("Accept-Encoding");
    expect(known.headers.get("Set-Cookie")).toBeNull();
    expect(known.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    // The CDN keeps it for a minute (S35).
    expect(known.headers.get("CDN-Cache-Control")).toBe("public, max-age=60");
  }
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
  for (const path of ["/en", "/", "/hc", "/en/nothing", "/fr/", "/nothing.js", "/assets/no.js"]) {
    const { headers } = await ask(path);
    expect(headers.get("Referrer-Policy"), path).toBe("no-referrer");
    expect(headers.get("X-Content-Type-Options"), path).toBe("nosniff");
  }
  for (const path of [...filesOf(await textOf("/en")), "/favicon.svg", "/sw.js"]) {
    const { status, headers } = await ask(path);
    expect(status, path).toBe(200);
    expect(headers.get("X-Content-Type-Options"), path).toBe("nosniff");
  }
});

test("answers with the right status", async () => {
  expect((await ask("/en/nothing")).status).toBe(404);
  expect((await ask("/nothing")).status).toBe(404);
  expect((await ask("/de")).status).toBe(404);
  // Not a white page either.
  for (const path of ["/en/p/abc.def", "/en.html", "/robots.php"]) {
    const answer = await ask(path);
    expect(answer.status, path).toBe(404);
    expect(await answer.text(), path).toContain("<h1");
  }
  // A page in the place of a script of the last release would break the app that asks for it.
  const old = await ask("/assets/index-old.js");
  expect(old.status).toBe(404);
  expect(await old.text()).toBe("");
  expect((await ask("/en", {}, { method: "POST" })).status).toBe(405);
  const head = await ask("/en", {}, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
});

/** What can stand behind an address: said twice, empty, broken, very long, or meant to do harm. */
const ODD = [
  "?q=a&q=b",
  "?q=&q=",
  "?q",
  "?q[]=a&q[x]=b",
  "?q=%E0%A4%A",
  "?%=1&q=%",
  "?q=%00%0D%0Ax:1",
  "?&&==",
  "?__proto__=1&constructor=2&q=__proto__",
  "?q=2:99999999999999999999",
  "?q=(((*[",
  "?q=%F0%9F%98%80%D8%A7",
  `?q=${"a".repeat(8_000)}`,
  `?${"q=a&".repeat(2_000)}`,
];

test("no address makes a page fail, whatever stands in it", async () => {
  const routes = [
    ...(await Bun.file(join(HOME, "file-routes.d.ts")).text()).matchAll(/path: "([^"]+)"/g),
  ]
    .map(([, path]) =>
      path!.replace(":lang", "fr").replace(/\*.*$/, "nothing").replace(/:\w+/g, "2"),
    )
    .map((path) => (path.length > 1 ? path.replace(/\/$/, "") : path));
  expect(routes.length).toBeGreaterThan(2);
  const paths = [...routes, "/", "/search", "/fr/offline"].flatMap((path) =>
    ODD.map((odd) => path + odd),
  );
  const broken = ["/en/%E0%A4%A", "/en/%", "/%", "/en/%00", "/en/..%2f..%2fetc", "/en/%2F%2Fevil"];
  for (const path of [...paths, ...broken, `/en/${"a".repeat(8_000)}`]) {
    const { status } = await ask(path);
    expect([200, 404], path.slice(0, 80)).toContain(status);
  }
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

const MAIL_LINKS = ["/verify-email", "/reset-password", "/confirm-email-change"];
const ACCOUNT = [...MAIL_LINKS, "/sign-in", "/sign-up", "/forgot-password", "/settings"];

test("keeps a page of an account with nobody on the way, and out of every search", async () => {
  for (const path of ACCOUNT) {
    for (const address of [path, `/en${path}`, `/fa${path}?token=SECRET`, `/en${path}/`]) {
      const answer = await ask(address);
      expect(answer.headers.get("Cache-Control"), address).toBe("private, no-store");
      expect(answer.headers.get("CDN-Cache-Control"), address).toBeNull();
      expect(answer.headers.get("Referrer-Policy"), address).toBe("no-referrer");
      const html = await answer.text();
      if (answer.status === 308) continue;
      expect(answer.status, address).toBe(200);
      expect(html, address).toMatch(/<meta name="robots" content="noindex"/);
      expect(html, address).not.toMatch(/canonical|hreflang="x-default"/);
    }
  }
});

test("knows a page of an account however it is written", async () => {
  for (const path of ACCOUNT) {
    for (const one of [
      `/en${path.toUpperCase()}`,
      `/EN${path}`,
      path.replace(/^\/./, (first) => first.toUpperCase()),
      `/en${path.replace(/[ei]/, (letter) => `%${letter.charCodeAt(0).toString(16)}`)}`,
      `/en/${path}/`,
    ]) {
      const answer = await ask(one);
      // A link of a mail without a language is led on by its own page at once.
      if (answer.status !== 200 || !MAIL_LINKS.includes(path)) {
        expect(answer.status, one).toBe(308);
        expect(answer.headers.get("Location"), one).toMatch(new RegExp(`^(/en)?${path}$`));
      }
      expect(answer.headers.get("Cache-Control"), one).toBe("private, no-store");
      expect(answer.headers.get("CDN-Cache-Control"), one).toBeNull();
    }
  }
});

test("lets nobody keep a page that is not known to be public", async () => {
  for (const path of [
    "/en/nothing",
    "/nothing",
    "/en/settings/x",
    "/en/settings%20x",
    "/nothing/",
  ]) {
    const answer = await ask(path);
    expect(answer.headers.get("Cache-Control"), path).toBe("private, no-store");
    expect(answer.headers.get("CDN-Cache-Control"), path).toBeNull();
  }
});

test("never writes the token of a link into a page, and loads nothing before it is gone", async () => {
  for (const path of MAIL_LINKS) {
    for (const address of [
      `${path}?token=SECRET`,
      `/fr${path}?token=SECRET`,
      `/fr${path}?a=SECRET`,
      // As others write it, and as mail programs do.
      `/fr${path.toUpperCase()}?token=SECRET`,
      `/fr${path}/?token=SECRET`,
      `${path}%3Ftoken=SECRET`,
      `/fr${path}%253Ftoken%253DSECRET`,
      `/fr${path};token=SECRET`,
      `${path}&token=SECRET`,
    ]) {
      const answer = await ask(address);
      expect(answer.status, address).toBe(200);
      expect(answer.headers.get("Cache-Control"), address).toBe("private, no-store");
      const html = await answer.text();
      expect(html, address).not.toContain("SECRET");
      // The app is not there yet, and no file that could be told the address.
      expect(html, address).not.toContain("/assets/");
      for (const language of LANGUAGES) expect(html).toContain(`href="/${language}${path}"`);
      expect(html).toContain("<noscript>");
    }
    // Without a token it is a page like the others.
    expect(await textOf(`/fr${path}`)).toContain("/assets/");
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
    const answer = await fetch(`${web.base}/en`, {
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

test("writes out no colour that the kit does not have", async () => {
  const css = await Bun.file(join(HOME, "../../packages/ui/src/tokens.css")).text();
  const colours = (rule: string): Record<string, string> => {
    const at = css.indexOf(`${rule} {`);
    expect(at, rule).toBeGreaterThan(-1);
    const found = css.slice(at, css.indexOf("}", at)).matchAll(/--([\w-]+): (#\w{6});/g);
    return Object.fromEntries([...found].map(([, name, value]) => [name, value]));
  };
  const light = colours("\n:root");
  const dark = colours('  :root[data-theme="dark"]');
  const cover = colours("\n.cover");

  // By day, when the device is dark, and when dark was chosen.
  const plain = await textOf("/en/offline");
  const written = [...plain.matchAll(/\{([^{}]*--page:[^{}]*)\}/g)].map(([, rule]) =>
    Object.fromEntries(
      [...rule!.matchAll(/--([\w-]+):(#\w+)/g)].map(([, name, value]) => [name, value]),
    ),
  );
  expect(written).toHaveLength(3);
  for (const [at, theme] of [light, dark, dark].entries()) {
    expect(Object.keys(written[at])).toEqual(["page", "ink", "ink-2", "brand"]);
    expect(theme).toMatchObject(written[at]);
  }
  expect(await (await ask("/en/app.webmanifest")).json()).toMatchObject({
    background_color: light.page,
    theme_color: cover.page,
  });
  const bars = [...(await textOf("/en")).matchAll(/<meta name="theme-color"[^>]*>/g)].map(String);
  expect(bars).toHaveLength(1);
  expect(bars[0]).toContain(`content="${cover.page}"`);
  const icon = [...(await textOf("/favicon.svg")).matchAll(/"(#\w+)"/g)].map(([, value]) => value!);
  expect(icon).toEqual([cover.page!, cover.ink!, cover.gold!]);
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

test("holds no test, and nothing that runs one", async () => {
  for (const file of new Bun.Glob("{client,server}/**/*.js").scanSync(join(HOME, "dist"))) {
    expect(await Bun.file(join(HOME, "dist", file)).text(), file).not.toMatch(/vitest/i);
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
