import { getMe, restoreSession, setAccessToken } from "@qp/api-client";
import { replacePage } from "@qp/app/page";
import { Show } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useMe } from "~/lib/account";
import { keepToken, readToken } from "~/lib/mail-token";
import { useSession } from "~/lib/session";
import { fakeBrowser, openTab, signedInAs, until, type FakeAPI, type Tab } from "~/lib/testing";

vi.mock("@qp/app/page", async (original) => ({
  ...(await original<typeof import("@qp/app/page")>()),
  replacePage: vi.fn(),
}));

vi.mock("@qp/api-client", async (original) => {
  const real = await original<typeof import("@qp/api-client")>();
  return { ...real, restoreSession: vi.fn(real.restoreSession) };
});

const MARK = "qp.web.signed-in";
const LEFT_OPEN = "qp.web.left-open";
const never = () => new Promise<Response>(() => undefined);
let api: FakeAPI;
let tab: Tab;

function Who() {
  const { state } = useSession();
  const me = useMe();
  return (
    <p>
      {state()} · {me.data?.name ?? "nobody"} · <Show when={me.error}>an error</Show>
      <button onClick={me.refetch} />
    </p>
  );
}
const refetch = () => tab.root.querySelector("button")!.click();
const hidden = () => document.documentElement.style.visibility === "hidden";
const settle = () => new Promise((r) => setTimeout(r, 30));
const transition = (type: string, persisted = true) =>
  window.dispatchEvent(Object.assign(new Event(type), { persisted }));
/** Somebody signs in or out in another tab, as this one hears of it. */
const otherTab = (user: string | null) => {
  if (user === null) localStorage.removeItem(MARK);
  else signedInAs(user);
  window.dispatchEvent(new StorageEvent("storage", { key: MARK }));
};

beforeEach(() => {
  api = fakeBrowser();
  // Of the person in the test before.
  setAccessToken(undefined);
  vi.mocked(replacePage).mockClear();
  history.replaceState(null, "", "/en/search?q=2");
});

afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("asks nothing at all for whoever never signed in here (LSN-1)", async () => {
  // Also with a cookie, which only somebody can have who signed in elsewhere.
  api.cookie = "ann";
  tab = openTab(Who);
  await tab.shows("signed-out");
  transition("pageshow");
  window.dispatchEvent(new Event("online"));
  await settle();
  expect(replacePage).not.toHaveBeenCalled();
  expect(hidden()).toBe(false);
  expect(api.asked).toEqual([]);
});

it("asks once when the session is over, and not again on the next page", async () => {
  signedInAs("ann");
  api.revoked.add("ann");
  tab = openTab(Who);
  expect(tab.root.textContent).toContain("unknown");
  await tab.shows("signed-out");
  expect(api.asked).toEqual(["POST /v1/auth/refresh"]);
  tab.close();
  tab = openTab(Who);
  await tab.shows("signed-out");
  expect(api.asked).toEqual(["POST /v1/auth/refresh"]);
});

it("keeps the mark of a sign-in that came while the last session was refused", async () => {
  signedInAs("ann");
  let refuse!: () => void;
  api.routes["POST /v1/auth/refresh"] = () =>
    new Promise((done) => (refuse = () => done(Response.json({}, { status: 401 }))));
  tab = openTab(Who);
  await until(() => expect(refuse).toBeDefined());
  delete api.routes["POST /v1/auth/refresh"];
  otherTab("bob");
  refuse();
  await tab.shows("signed-in · Bob");
  expect(localStorage.getItem(MARK)).not.toBeNull();
});

it("asks for the session when the page has nothing better to do", async () => {
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (work: () => void) => idle.push(work));
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  signedInAs("ann");
  tab = openTab(Who);
  await settle();
  expect(api.asked).toEqual([]);
  idle.forEach((work) => work());
  await tab.shows("signed-in · Ann");
});

it("signs out where it is, and the next person gets a page of their own", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  await tab.session.signOut();
  await tab.shows("signed-out · nobody");
  expect(replacePage).not.toHaveBeenCalled();
  expect(localStorage.getItem(MARK)).toBeNull();
  // Whatever still asks afterwards does it without the token.
  let sent: string | null = "none was sent";
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    sent = new Request(input, init).headers.get("authorization");
    return api.fetch(input, init);
  });
  await getMe().catch(() => undefined);
  expect(sent).toBeNull();
  // The same person again goes on here.
  expect(await tab.session.signIn("ann@example.com", "x", "/en")).toBe("here");
  await tab.shows("signed-in · Ann");
  await tab.session.signOut();
  expect(await tab.session.signIn("bob@example.com", "x", "/en")).toBe("leaving");
  expect(replacePage).toHaveBeenCalledWith("/en");
  expect(hidden()).toBe(true);
  expect(tab.root.textContent).not.toContain("Bob");
});

it("keeps nothing on the device about who it is, and nothing secret", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  await tab.session.signOut();
  await tab.session.signIn("ann@example.com", "x", "/");
  await tab.shows("signed-in · Ann");
  // One mark, which differs each time and says nothing about her.
  const [first] = Object.values({ ...localStorage });
  expect({ ...localStorage }).toEqual({ [MARK]: expect.stringMatching(/^[a-z0-9]+$/) });
  await tab.session.signOut();
  await tab.session.signIn("ann@example.com", "x", "/");
  expect(localStorage.getItem(MARK)).not.toBe(first);
  expect({ ...sessionStorage }).toEqual({});
});

it("does not say signed out when the server did not hear of it", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.fail("POST /v1/auth/logout", 503);
  await expect(tab.session.signOut()).rejects.toThrow();
  expect(tab.session.state()).toBe("signed-in");
  expect(replacePage).not.toHaveBeenCalled();
  // Ended already, which is what they want.
  api.fail("POST /v1/auth/logout", 401);
  await tab.session.signOut();
  expect(tab.session.state()).toBe("signed-out");
  expect(replacePage).not.toHaveBeenCalled();
});

const timers = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });

it("forgets the session after a sign-out without an answer, and brings nobody back", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  timers();
  api.routes["POST /v1/auth/logout"] = never;
  const out = tab.session.signOut();
  await vi.advanceTimersByTimeAsync(9_000);
  expect(replacePage).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_500);
  expect(await out).toBe(false);
  vi.useRealTimers();
  expect(hidden()).toBe(false);
  expect(tab.session.state()).toBe("signed-out");
  expect(localStorage.getItem(MARK)).toBeNull();
  tab.close();

  // The next page has a good cookie, and must not use it.
  const before = api.times("POST /v1/auth/refresh");
  tab = openTab(Who);
  await tab.shows("signed-out");
  expect(tab.session.isLeftOpen()).toBe(true);
  expect(api.times("POST /v1/auth/refresh")).toBe(before);

  delete api.routes["POST /v1/auth/logout"];
  expect(await tab.session.signOut()).toBe(true);
  await until(() => expect(tab.session.isLeftOpen()).toBe(false));
  expect(localStorage.getItem(LEFT_OPEN)).toBeNull();
});

it("does the same when the network fails, until somebody signs in", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.routes["POST /v1/auth/logout"] = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await tab.session.signOut()).toBe(false);
  tab.close();
  tab = openTab(Who);
  await tab.shows("signed-out");
  await tab.session.signIn("bob@example.com", "x", "/");
  await tab.shows("signed-in · Bob");
  expect(tab.session.isLeftOpen()).toBe(false);
  expect(localStorage.getItem(LEFT_OPEN)).toBeNull();
});

it("keeps the session when it could not write down that the cookie is left", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.routes["POST /v1/auth/logout"] = () => Promise.reject(new TypeError("Failed to fetch"));
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  await expect(tab.session.signOut()).rejects.toThrow("Failed to fetch");
  blocked.mockRestore();
  expect(tab.session.state()).toBe("signed-in");
});

it("signs out on every device, and is still signed in when nobody confirmed that", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.fail("POST /v1/auth/logout-everywhere", 503);
  await expect(tab.session.signOutEverywhere()).rejects.toThrow();
  expect(tab.session.state()).toBe("signed-in");
  api.routes["POST /v1/auth/logout-everywhere"] = () => new Response(null, { status: 204 });
  await tab.session.signOutEverywhere();
  await tab.shows("signed-out · nobody");
  expect(localStorage.getItem(MARK)).toBeNull();
  expect(replacePage).not.toHaveBeenCalled();
});

it("ends a sign-in that gets no answer after 10 seconds", async () => {
  tab = openTab(Who);
  await tab.shows("signed-out");
  timers();
  api.routes["POST /v1/auth/login"] = never;
  const failed = expect(tab.session.signIn("ann@example.com", "x", "/")).rejects.toThrow(
    "no answer in time",
  );
  await vi.advanceTimersByTimeAsync(10_500);
  await failed;
  expect(tab.session.state()).toBe("signed-out");
});

it("does not count a late answer to the cookie after somebody signed in", async () => {
  signedInAs("bob");
  let answer: ((isIn: boolean) => void) | undefined;
  vi.mocked(restoreSession).mockImplementationOnce(() => new Promise((done) => (answer = done)));
  tab = openTab(Who);
  await until(() => expect(answer).toBeDefined());
  await tab.session.signIn("ann@example.com", "x", "/");
  await tab.shows("signed-in · Ann");
  answer!(false);
  await settle();
  expect(tab.session.state()).toBe("signed-in");
  expect(localStorage.getItem(MARK)).not.toBeNull();
});

it("ends the session at once when the account is disabled (ACC-7)", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  // The access token is good for some minutes more.
  api.fail("GET /v1/me", 403, { code: "account_disabled" });
  refetch();
  await tab.shows("signed-out · nobody");
  expect(hidden()).toBe(false);
  expect(replacePage).not.toHaveBeenCalled();
  expect(localStorage.getItem(MARK)).toBeNull();
});

it("does not keep trying the cookie of a disabled account", async () => {
  signedInAs("ann");
  api.fail("POST /v1/auth/refresh", 403, { code: "account_disabled" });
  tab = openTab(Who);
  await tab.shows("signed-out");
});

it("empties the cache when the API ends the session, and the page stays", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.revoked.add("ann");
  refetch();
  await tab.shows("signed-out · nobody");
  expect(replacePage).not.toHaveBeenCalled();
  const kept = tab.cache.getQueryCache().getAll();
  expect(kept.filter((q) => q.state.data !== undefined)).toEqual([]);
  // That is how the other tabs hear of it.
  await until(() => expect(localStorage.getItem(MARK)).toBeNull());
});

it("keeps the session for a missing permission and for a server that is down", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.fail("GET /v1/me", 403, { code: "insufficient_permissions" });
  refetch();
  await tab.shows("an error");
  expect(tab.session.state()).toBe("signed-in");
  expect(replacePage).not.toHaveBeenCalled();
});

it("tries again by itself while nobody answers", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  signedInAs("ann");
  api.fail("POST /v1/auth/refresh", 503);
  tab = openTab(Who);
  await tab.shows("unreachable");
  expect(replacePage).not.toHaveBeenCalled();
  delete api.routes["POST /v1/auth/refresh"];
  vi.advanceTimersByTime(15_000);
  await tab.shows("signed-in · Ann");
  const before = api.times("POST /v1/auth/refresh");
  vi.advanceTimersByTime(60_000);
  await settle();
  expect(api.times("POST /v1/auth/refresh")).toBe(before);
});

it("tries again as soon as the browser is online", async () => {
  signedInAs("ann");
  api.routes["POST /v1/auth/refresh"] = () => Promise.reject(new TypeError("Failed to fetch"));
  tab = openTab(Who);
  await tab.shows("unreachable");
  delete api.routes["POST /v1/auth/refresh"];
  window.dispatchEvent(new Event("online"));
  await tab.shows("signed-in · Ann");
});

it("is signed out where it is when another tab signs out", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  otherTab(null);
  await tab.shows("signed-out · nobody");
  expect(hidden()).toBe(false);
  expect(replacePage).not.toHaveBeenCalled();
});

it("starts anew when somebody else signs in in another tab, and not for the same person", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  otherTab("ann");
  await settle();
  await tab.shows("signed-in · Ann");
  expect(replacePage).not.toHaveBeenCalled();
  otherTab("bob");
  await until(() => expect(replacePage).toHaveBeenCalledWith("/en/search?q=2"));
  expect(hidden()).toBe(true);
});

it("is signed in when another tab does", async () => {
  tab = openTab(Who);
  await tab.shows("signed-out");
  signedInAs("ann");
  otherTab("ann");
  await tab.shows("signed-in · Ann");
});

it("starts anew when the API says that it is somebody else by now", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  // Signed in on the admin app, which shares the cookie: this page hears nothing of it.
  api.routes["GET /v1/me"] = () => Response.json(api.person("bob"));
  refetch();
  await until(() => expect(replacePage).toHaveBeenCalledWith("/en/search?q=2"));
  expect(hidden()).toBe(true);
});

it("goes on after the access token has ended, and loads anew when the cookie is somebody else's", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.expire();
  refetch();
  await until(() => expect(api.times("POST /v1/auth/refresh")).toBe(2));
  await tab.shows("signed-in · Ann");
  expect(replacePage).not.toHaveBeenCalled();
  // Bob signed in on the admin app. Nothing Ann began here may be sent in his name.
  signedInAs("bob");
  api.expire();
  const before = api.times("GET /v1/me");
  refetch();
  // The session of Ann is over on this page, until it has asked whose the cookie is.
  await tab.shows("signed-out · nobody");
  await until(() => expect(replacePage).toHaveBeenCalledTimes(1));
  expect(hidden()).toBe(true);
  // The one that was refused is not sent again with his token. The second asks who he is.
  expect(api.times("GET /v1/me")).toBe(before + 2);
});

it("a page that comes back from the browser's memory is loaded again", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  transition("pagehide", false);
  expect(hidden()).toBe(false);
  transition("pagehide");
  expect(hidden()).toBe(true);
  keepToken("/verify-email", "x");
  transition("pageshow");
  expect(replacePage).toHaveBeenCalledWith("/en/search?q=2");
  // Nor is a link of whoever was here before.
  expect(readToken("/verify-email")).toBeUndefined();
});
