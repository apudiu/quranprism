import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ApiError } from "./error";
import { configure, request, restoreSession, setAccessToken } from "./request";

type Answer = [status: number, body?: unknown, headers?: Record<string, string>];
interface Call {
  url: string;
  authorization: string | null;
}

let calls: Call[];
let signedOut: number;

/** Stands in for the API: answers by path, one answer after the other, the last one for good. */
function api(answers: Record<string, Answer[]>): void {
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, authorization: new Headers(init.headers).get("Authorization") });
    const left = answers[url];
    const next = left !== undefined && left.length > 1 ? left.shift() : left?.[0];
    if (next === undefined) return Promise.reject(new Error(`unexpected: ${url}`));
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
  configure({ baseUrl: "", onSignedOut: () => void signedOut++ });
});
afterEach(() => vi.unstubAllGlobals());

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

test("a refresh that fails for another reason keeps the session", async () => {
  api({
    "/v1/me": [[401, problem(401, "unauthorized")]],
    "/v1/auth/refresh": [[503, problem(503, "unavailable")]],
  });
  setAccessToken("a");
  await expect(request("/v1/me")).rejects.toMatchObject({ status: 503 });
  expect(signedOut).toBe(0);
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
