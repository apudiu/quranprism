// The parts of the server that need no page. The rest is asked as a browser asks it: e2e/.
import { createHash } from "node:crypto";

import { expect, it, vi } from "vitest";

import { straight } from "~/server/addresses";
import { apiFetch } from "~/server/api";
import { policy, withoutNonce } from "~/server/policy";
import { readSettings, type Settings } from "~/server/settings";

const event = vi.hoisted(() => ({ now: undefined as unknown }));
vi.mock("@solidjs/web", async (original) => ({
  ...(await original<typeof import("@solidjs/web")>()),
  getRequestEvent: () => event.now,
}));

it.each([
  ["/en", undefined],
  ["/", undefined],
  ["/surah/2", undefined],
  ["/en/", "/en"],
  ["/EN/surah/2", "/en/surah/2"],
  ["/zh-hans", "/zh-Hans"],
  ["/zh/search", "/zh-Hans/search"],
  ["/zh-CN", "/zh-Hans"],
  ["/en//surah", "/en/surah"],
  // A browser takes both of these for another host.
  ["//evil.example", "/evil.example"],
  ["/\\evil.example", "/evil.example"],
])("%s is written %s", (path, right) => expect(straight(path)).toBe(right));

const from = { api: undefined, media: ["https://media.example"] };
const sum = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

it("lets a page load its own scripts and our sound, and nothing else", () => {
  const rules = new Map(
    policy(["a()", "b()", "a()"], [], from)
      .split("; ")
      .map((rule) => [rule.split(" ")[0]!, rule.split(" ").slice(1)]),
  );
  expect(rules.get("default-src")).toEqual(["'self'"]);
  expect(rules.get("script-src")).toEqual(["'self'", sum("a()"), sum("b()")]);
  expect(rules.get("style-src")).toEqual(["'self'"]);
  expect(rules.get("media-src")).toEqual(["'self'", "blob:", "https://media.example"]);
  expect(rules.get("connect-src")).toEqual(["'self'", "https://media.example"]);
  expect(rules.get("object-src")).toEqual(["'none'"]);
  expect(rules.get("frame-ancestors")).toEqual(["'none'"]);
  expect(policy([], [], { ...from, api: "https://api.example/x" })).toContain(
    "connect-src 'self' https://api.example ",
  );
});

it("knows our scripts by the nonce, and leaves none in the page", () => {
  const html =
    '<script nonce="n1">ours()</script><script>theirs()</script><script nonce="n1" src="/a.js"></script>' +
    '<style nonce="n1">a{}</style><p title="&lt;script nonce=n1>">';
  const page = withoutNonce(html, "n1");
  expect(page.scripts).toEqual(["ours()"]);
  expect(page.styles).toEqual(["a{}"]);
  expect(page.html).not.toContain('nonce="n1"');
});

const settings: Settings = {
  webOrigin: "https://web.example",
  apiOrigin: "https://api.example",
  countryHeader: "CF-IPCountry",
  mediaOrigins: [],
};

function visit(headers: Record<string, string>) {
  const now = { request: new Request("https://web.example/en", { headers }), locals: {} };
  event.now = now;
  return now.locals as { isPrivate?: boolean };
}

it("hands the country on to the API, and nothing else of whoever asks (SRC-8)", async () => {
  visit({ "CF-IPCountry": "BD", Cookie: "qp_refresh=secret", "X-Forwarded-For": "192.0.2.1" });
  const asked: Request[] = [];
  const ask = apiFetch(settings, ((input: Request) => {
    asked.push(input);
    return Promise.resolve(new Response());
  }) as typeof fetch);
  await ask("https://api.example/v1/surahs");
  expect([...asked[0]!.headers]).toEqual([["cf-ipcountry", "BD"]]);
  // Not to anybody else.
  await ask("https://elsewhere.example/");
  expect([...asked[1]!.headers]).toEqual([]);
});

it.each([
  ["public, max-age=60", undefined],
  ["private, max-age=60", true],
  ["no-store", true],
])("an answer that says %s makes the page private: %s", async (cache, isPrivate) => {
  const locals = visit({});
  const answer = new Response(null, { headers: { "Cache-Control": cache } });
  const ask = (() => Promise.resolve(answer)) as unknown as typeof fetch;
  await apiFetch(settings, ask)("https://api.example/v1/surahs");
  expect(locals.isPrivate).toBe(isPrivate);
});

it("reads its settings, and says which one is wrong", () => {
  vi.stubEnv("APP_BASE_URL", "https://web.example/path");
  vi.stubEnv("API_ORIGIN", "http://api:3000");
  vi.stubEnv("MEDIA_ORIGINS", "https://a.example/x, https://b.example");
  expect(readSettings()).toMatchObject({
    webOrigin: "https://web.example",
    apiOrigin: "http://api:3000",
    mediaOrigins: ["https://a.example", "https://b.example"],
  });
  vi.stubEnv("API_ORIGIN", "api");
  expect(() => readSettings()).toThrow('API_ORIGIN is "api"');
  vi.unstubAllEnvs();
});
