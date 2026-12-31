import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ApiError, NO_ANSWER, UNREADABLE } from "./error";
import { configure, request, restoreSession, setAccessToken, takeAccessToken } from "./request";

type Answer = [status: number, body?: unknown, headers?: Record<string, string>];
interface Call {
  url: string;
  authorization: string | null;
}
/** What the last of them was sent with. */
let sent: RequestInit | undefined;

let calls: Call[];
let signedOut: number;

/** Stands in for the API: answers by path, one answer after the other, the last one for good. */
function api(answers: Record<string, (Answer | "silence")[]>): void {
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, authorization: new Headers(init.headers).get("Authorization") });
    sent = init;
    const left = answers[url];
    const next = left !== undefined && left.length > 1 ? left.shift() : left?.[0];
    if (next === undefined) return Promise.reject(new Error(`unexpected: ${url}`));
    if (next === "silence") {
      return new Promise((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error)),
      );
    }
    const [status, body, headers] = next;
    const text = typeof body === "string" ? body : body === undefined ? null : JSON.stringify(body);
    return Promise.resolve(new Response(text, headers ? { status, headers } : { status }));
  });
}

/** An access token as the API writes it, for that person. */
const tokenOf = (sub: string, nth = 1): string =>
  `h.${btoa(JSON.stringify({ sub, nth, name: "\u00ff\u00fe?>" }))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")}.s`;

const problem = (status: number, code: string) => ({ title: "x", status, detail: "words", code });

beforeEach(() => {
  calls = [];
  signedOut = 0;
  setAccessToken(undefined);
  configure({
    baseUrl: "",
    fetch: undefined,
    onSignedOut: () => void signedOut++,
    share: (ask) => ask(),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("asks with the fetch that it was given, and nobody else's", async () => {
  api({});
  const asked: string[] = [];
  configure({
    baseUrl: "https://api.example",
    fetch: (url, init) => {
      asked.push(`${init.method ?? "GET"} ${url}`);
      return Promise.resolve(Response.json({ id: "2" }));
    },
  });
  expect(await request("/v1/me")).toEqual({ id: "2" });
  expect(asked).toEqual(["GET https://api.example/v1/me"]);
  expect(calls).toEqual([]);
});

test("answers with the body, and sends the token", async () => {
  api({ "/v1/me": [[200, { id: "1" }]] });
  setAccessToken("a");
  expect(await request("/v1/me")).toEqual({ id: "1" });
  expect(calls).toEqual([{ url: "/v1/me", authorization: "Bearer a" }]);
});

test("puts the address of the API in front", async () => {
  api({ "https://api.example.com/v1/me": [[204]] });
  configure({ baseUrl: "https://api.example.com" });
  expect(await request("/v1/me")).toBeUndefined();
});

test("throws what the API says about the fields", async () => {
  const body = {
    ...problem(422, "validation_failed"),
    errors: [
      { location: "body.email", message: "m" },
      { location: "body.items[0].body.name", message: "n" },
      { location: "query.limit", message: "o" },
    ],
  };
  api({ "/v1/auth/signup": [[422, body]] });
  const error = await request("/v1/auth/signup", { method: "POST" }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({
    status: 422,
    code: "validation_failed",
    fields: [
      { field: "email", message: "m" },
      { field: "items[0].body.name", message: "n" },
      { field: "query.limit", message: "o" },
    ],
  });
});

test.each([
  ["seconds", "30", 30],
  ["a date", new Date(Date.now() + 60_000).toUTCString(), 60],
  ["a date that is over", "Wed, 21 Oct 2015 07:28:00 GMT", 0],
  ["nothing to read", "soon", undefined],
])("says when to ask again: %s", async (_, header, seconds) => {
  api({ "/v1/me": [[429, problem(429, "rate_limited"), { "Retry-After": header }]] });
  const error = await request("/v1/me").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  const { retryAfter } = error as ApiError;
  if (seconds === undefined) expect(retryAfter).toBeUndefined();
  // The clock goes on between the two.
  else expect(Math.abs((retryAfter ?? -9) - seconds)).toBeLessThanOrEqual(1);
});

test("an answer without the header says nothing about asking again", async () => {
  api({ "/v1/me": [[503, problem(503, "unavailable")]] });
  await expect(request("/v1/me")).rejects.toMatchObject({ retryAfter: undefined });
});

test("an answer that is not from the API is an ApiError too", async () => {
  api({ "/v1/me": [[502, "<html>Bad gateway</html>"]] });
  await expect(request("/v1/me")).rejects.toMatchObject({ status: 502, code: "unknown" });
});

test("a success that nobody can read is an ApiError with its status", async () => {
  api({ "/v1/me": [[200, "<html>Please sign in</html>"]] });
  const error = await request("/v1/me").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 200, code: UNREADABLE });
});

test.each([
  ["null", "null", []],
  ["a list", "[1]", []],
  ["a number for its words", { detail: 7, code: 7, errors: 7 }, []],
  [
    "errors that lack a part",
    { errors: [null, { location: "body.a" }, { message: "m" }] },
    [{ field: "", message: "m" }],
  ],
])("a refusal of %s keeps its status", async (_, body, fields) => {
  api({ "/v1/me": [[422, body]] });
  const error = await request("/v1/me").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 422, code: "unknown", fields });
});

test("a token that ran out is renewed once for all who ask", async () => {
  api({
    "/v1/me": [[401, problem(401, "unauthorized")], [401], [200, "1"]],
    "/v1/auth/refresh": [[200, { access_token: tokenOf("ann", 2) }]],
  });
  setAccessToken(tokenOf("ann"));
  expect(await Promise.all([request("/v1/me"), request("/v1/me")])).toEqual([1, 1]);
  expect(calls.filter(({ url }) => url === "/v1/auth/refresh")).toHaveLength(1);
  expect(calls.at(-1)?.authorization).toBe(`Bearer ${tokenOf("ann", 2)}`);
  expect(signedOut).toBe(0);
});

test("a refused refresh ends the session, once", async () => {
  api({
    "/v1/me": [[401, problem(401, "unauthorized")]],
    "/v1/auth/refresh": [[401, problem(401, "unauthorized")]],
  });
  setAccessToken("a");
  await expect(request("/v1/me")).rejects.toMatchObject({ status: 401 });
  expect(signedOut).toBe(1);
});

test.each([
  ["a server that is down", 503, problem(503, "unavailable")],
  ["too many requests", 429, problem(429, "rate_limited")],
  ["a page of the network", 200, "<html>Please sign in</html>"],
  ["an answer without a token", 200, {}],
  ["an answer of null", 200, "null"],
])("a refresh that brings %s keeps the session", async (_, status, body) => {
  api({
    "/v1/me": [[401, problem(401, "unauthorized")]],
    "/v1/auth/refresh": [[status, body]],
  });
  setAccessToken("a");
  const error = await request("/v1/me").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status });
  expect(signedOut).toBe(0);
});

test("a refused sign-out asks for no refresh", async () => {
  api({ "/v1/auth/logout": [[401, problem(401, "unauthorized")]] });
  setAccessToken(tokenOf("ann"));
  await expect(request("/v1/auth/logout")).rejects.toMatchObject({ status: 401 });
  expect(calls).toHaveLength(1);
});

test.each(["/v1/auth/login", "/v1/me"])("a guest's 401 on %s asks for no refresh", async (path) => {
  api({ [path]: [[401, problem(401, "invalid_credentials")]] });
  await expect(request(path)).rejects.toMatchObject({ status: 401 });
  expect(calls).toHaveLength(1);
});

test("at the start of an app nobody is signed out who was not signed in", async () => {
  api({ "/v1/auth/refresh": [[401, problem(401, "unauthorized")]] });
  expect(await restoreSession()).toBe(false);
  expect(signedOut).toBe(0);
});

const asked = (path: string): number => calls.filter(({ url }) => url === path).length;

test.each([
  ["somebody else", tokenOf("ann"), tokenOf("bob")],
  ["nobody who can be read", tokenOf("ann"), "b"],
  ["a second one that nobody can read", "a", "b"],
])("a refresh that brings %s ends the session, and repeats nothing", async (_, mine, other) => {
  // The other app shares the cookie, and somebody else signed in there.
  api({
    "/v1/me": [
      [401, problem(401, "unauthorized")],
      [200, "1"],
    ],
    "/v1/groups": [
      [401, problem(401, "unauthorized")],
      [200, "1"],
    ],
    "/v1/auth/refresh": [[200, { access_token: other }]],
  });
  setAccessToken(mine);
  const both = await Promise.allSettled([
    request("/v1/me"),
    request("/v1/groups", { method: "POST", body: "{}" }),
  ]);
  for (const one of both)
    expect(one).toMatchObject({ status: "rejected", reason: { status: 401 } });
  expect([asked("/v1/me"), asked("/v1/groups"), asked("/v1/auth/refresh")]).toEqual([1, 1, 1]);
  expect(signedOut).toBe(1);
  // The token is gone as well.
  await request("/v1/me");
  expect(calls.at(-1)?.authorization).toBeNull();
});

/** Two requests are sent as Ann; the second is refused only after `meanwhile`. */
async function refusedLate(meanwhile: () => Promise<unknown> | void): Promise<unknown> {
  let refuse: (answer: Response) => void = () => undefined;
  const now = fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url !== "/v1/late" || asked(url) > 0) return now(url, init);
    calls.push({ url, authorization: null });
    return new Promise<Response>((resolve) => (refuse = resolve));
  });
  setAccessToken(tokenOf("ann"));
  const late = request("/v1/late", { method: "POST" }).catch((e: unknown) => e);
  await meanwhile();
  refuse(new Response("{}", { status: 401 }));
  return late;
}

test("what is refused after the session has ended does not go on as somebody else", async () => {
  api({
    "/v1/me": [[401]],
    "/v1/late": [[200, "1"]],
    "/v1/auth/refresh": [[200, { access_token: tokenOf("bob") }]],
  });
  const late = await refusedLate(() => request("/v1/me").catch(() => undefined));
  expect(late).toMatchObject({ status: 401 });
  expect([asked("/v1/late"), asked("/v1/auth/refresh"), signedOut]).toEqual([1, 1, 1]);
});

test.each([
  ["somebody else", "bob", 1],
  ["the same person", "ann", 2],
])("what is refused after a sign-in here as %s", async (_, person, times) => {
  api({ "/v1/late": [[200, "1"]] });
  await refusedLate(() => setAccessToken(tokenOf(person, 2)));
  expect([asked("/v1/late"), signedOut]).toEqual([times, 0]);
});

test.each([
  ["a sign-out", undefined, false],
  ["a sign-in", tokenOf("bob"), true],
])("%s during a refresh counts more than its answer", async (_, token, isIn) => {
  api({
    "/v1/me": [[200, "1"]],
    "/v1/auth/refresh": [[200, { access_token: tokenOf("ann", 2) }]],
  });
  setAccessToken(tokenOf("ann"));
  const restored = restoreSession();
  setAccessToken(token);
  expect(await restored).toBe(isIn);
  await request("/v1/me");
  expect(calls.at(-1)?.authorization).toBe(token ? `Bearer ${token}` : null);
});

test("at the start of an app whoever has the cookie is signed in", async () => {
  api({
    "/v1/me": [[200, "1"]],
    "/v1/auth/refresh": [[200, { access_token: tokenOf("bob") }]],
  });
  expect(await restoreSession()).toBe(true);
  await request("/v1/me");
  expect(calls.at(-1)?.authorization).toBe(`Bearer ${tokenOf("bob")}`);
  expect(signedOut).toBe(0);
});

test("what is sent again is the same request", async () => {
  api({
    "/v1/groups": [[401], [201, "1"]],
    "/v1/auth/refresh": [[200, { access_token: tokenOf("ann", 2) }]],
  });
  setAccessToken(tokenOf("ann"));
  const { signal } = new AbortController();
  const headers = { "Content-Type": "application/json" };
  await request("/v1/groups", { method: "POST", body: "{}", headers, signal });
  expect(asked("/v1/groups")).toBe(2);
  expect(sent).toMatchObject({ method: "POST", body: "{}", credentials: "include" });
  expect(sent?.signal).toBe(signal);
  expect(new Headers(sent?.headers).get("Content-Type")).toBe("application/json");
});

test("a refresh without an answer ends after ten seconds, and signs nobody out", async () => {
  vi.useFakeTimers();
  api({
    "/v1/me": [[401]],
    "/v1/auth/refresh": ["silence", [200, { access_token: tokenOf("ann", 2) }]],
  });
  setAccessToken(tokenOf("ann"));
  const ends = vi.fn();
  const both = [request("/v1/me"), request("/v1/me")].map((one) => one.catch(ends));
  await vi.advanceTimersByTimeAsync(9_900);
  expect(ends).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  await Promise.all(both);
  for (const [error] of ends.mock.calls) {
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: NO_ANSWER });
  }
  expect([ends.mock.calls.length, asked("/v1/auth/refresh"), signedOut]).toEqual([2, 1, 0]);
  // The next one asks anew.
  expect(await restoreSession()).toBe(true);
});

test.each([
  ["silence", "silence" as const],
  ["no network", undefined],
])("at the start of an app %s is not the same as nobody signed in", async (_, answer) => {
  vi.useFakeTimers();
  api({ "/v1/auth/refresh": answer ? [answer] : [] });
  const start = expect(restoreSession()).rejects.toMatchObject({ status: 0, code: NO_ANSWER });
  await vi.advanceTimersByTimeAsync(10_000);
  await start;
  expect(signedOut).toBe(0);
});

test("a caller who leaves ends the own wait, and not the refresh of the others", async () => {
  let answer: (response: Response) => void = () => undefined;
  let isEnded = false;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, authorization: null });
    if (url !== "/v1/auth/refresh") {
      const isNew = new Headers(init.headers).get("Authorization")?.includes(tokenOf("ann", 2));
      return Promise.resolve(new Response("1", { status: isNew ? 200 : 401 }));
    }
    init.signal?.addEventListener("abort", () => (isEnded = true));
    return new Promise<Response>((resolve) => (answer = resolve));
  });
  setAccessToken(tokenOf("ann"));
  const leaver = new AbortController();
  const left = request("/v1/me", { signal: leaver.signal });
  const stays = request("/v1/groups");
  await vi.waitFor(() => expect(asked("/v1/auth/refresh")).toBe(1));
  leaver.abort(new Error("left"));
  await expect(left).rejects.toThrow("left");
  // One who had left already does not wait either.
  await expect(request("/v1/me", { signal: leaver.signal })).rejects.toThrow("left");
  expect(isEnded).toBe(false);
  answer(new Response(JSON.stringify({ access_token: tokenOf("ann", 2) })));
  expect(await stays).toBe(1);
  expect(asked("/v1/auth/refresh")).toBe(1);
});

test("after a new sign-in nobody waits for the refresh of the session before", async () => {
  api({ "/v1/me": [[401]], "/v1/auth/refresh": ["silence"] });
  setAccessToken(tokenOf("ann"));
  const before = request("/v1/me").catch((e: unknown) => e);
  await vi.waitFor(() => expect(asked("/v1/auth/refresh")).toBe(1));
  const old = sent?.signal;
  setAccessToken(tokenOf("bob"));
  // Its late answer would set the cookie of Ann.
  expect(old?.aborted).toBe(true);
  const mine = restoreSession();
  expect(asked("/v1/auth/refresh")).toBe(2);
  expect(await before).toMatchObject({ status: 401 });
  // The end of the old one does not take the new one away.
  expect(restoreSession()).toBe(mine);
  setAccessToken(undefined);
  expect(await mine).toBe(false);
  expect(signedOut).toBe(0);
});

test("takes the new token of another tab, and only that of the same person", async () => {
  api({ "/v1/me": [[200, 1]] });
  const usedNow = async () => {
    await request("/v1/me");
    return calls.at(-1)!.authorization;
  };
  // Nobody is signed in here: another tab does not change that.
  takeAccessToken(tokenOf("ann"));
  expect(await usedNow()).toBeNull();
  setAccessToken(tokenOf("ann"));
  takeAccessToken(tokenOf("ann", 2));
  expect(await usedNow()).toBe(`Bearer ${tokenOf("ann", 2)}`);
  takeAccessToken(tokenOf("bob"));
  expect(await usedNow()).toBe(`Bearer ${tokenOf("ann", 2)}`);
});

test("asks for nothing when another tab has got the token, and looks whose it is", async () => {
  api({ "/v1/me": [[401], [200, 1], [401]] });
  let from = tokenOf("ann", 2);
  configure({ share: () => Promise.resolve(from) });
  setAccessToken(tokenOf("ann"));
  expect(await request("/v1/me")).toBe(1);
  expect(asked("/v1/auth/refresh")).toBe(0);
  from = tokenOf("bob");
  await expect(request("/v1/me")).rejects.toMatchObject({ status: 401 });
  expect(signedOut).toBe(1);
});
