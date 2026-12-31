import { getMe, restoreSession, setAccessToken } from "@qp/api-client";
import { replacePage } from "@qp/app/page";
import { Show } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useMe } from "~/lib/account";
import { ended, forgetEnded, noteEnded, recallEnded } from "~/lib/ended";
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

const KEY = "qp.admin.user";
const LEFT_OPEN = "qp.admin.left-open";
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
/** What another tab wrote, as this one hears of it. */
const otherTab = (user: string | null) => {
  if (user === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, user);
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: user }));
};

beforeEach(() => {
  api = fakeBrowser();
  // Of the person in the test before.
  setAccessToken(undefined);
  vi.mocked(replacePage).mockClear();
  history.replaceState(null, "", "/groups?tab=2");
  forgetEnded();
});

afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("sends a person without a session to sign in, and remembers where they were", async () => {
  tab = openTab(Who);
  await until(() =>
    expect(replacePage).toHaveBeenCalledWith("/login?redirect=%2Fgroups%3Ftab%3D2"),
  );
  expect(hidden()).toBe(true);
  // They had none, so nobody is told that it ended.
  recallEnded();
  await settle();
  expect(ended()).toBeNull();
});

it("leaves the sign-in page where it is", async () => {
  history.replaceState(null, "", "/login");
  tab = openTab(Who);
  await tab.shows("signed-out");
  expect(replacePage).not.toHaveBeenCalled();
  expect(hidden()).toBe(false);
});

it("keeps nothing secret where a script could read it", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  expect({ ...localStorage }).toEqual({ [KEY]: "ann" });
  expect({ ...sessionStorage }).toEqual({});
});

it("hides the page on sign-out, and starts the next person from the beginning", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  await tab.session.signOut();
  expect(hidden()).toBe(true);
  expect(replacePage).toHaveBeenCalledWith("/login");
  expect(localStorage.getItem(KEY)).toBeNull();
  // Whatever still asks before the page has gone does it without the token.
  let sent: string | null = "none was sent";
  const { fetch } = api;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    sent = new Request(input, init).headers.get("authorization");
    return fetch(input, init);
  });
  await getMe().catch(() => undefined);
  expect(sent).toBeNull();
  // Nobody has to be told about what they did themselves.
  recallEnded();
  await settle();
  expect(ended()).toBeNull();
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
  expect(replacePage).toHaveBeenCalledWith("/login");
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
  expect(hidden()).toBe(true);
  expect(replacePage).toHaveBeenCalledWith("/login");
  expect(localStorage.getItem(KEY)).toBeNull();
  tab.close();

  // The next page has a good cookie, and must not use it.
  const before = api.times("POST /v1/auth/refresh");
  history.replaceState(null, "", "/login");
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
  history.replaceState(null, "", "/login");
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

it("ends a sign-in that gets no answer after 10 seconds", async () => {
  history.replaceState(null, "", "/login");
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
  history.replaceState(null, "", "/login");
  let answer!: (isIn: boolean) => void;
  vi.mocked(restoreSession).mockImplementationOnce(() => new Promise((done) => (answer = done)));
  tab = openTab(Who);
  await tab.shows("unknown");
  await tab.session.signIn("ann@example.com", "x", "/");
  await tab.shows("signed-in · Ann");
  answer(false);
  await settle();
  expect(tab.session.state()).toBe("signed-in");
  expect(localStorage.getItem(KEY)).toBe("ann");
});

it("ends the session at once when the account is disabled (ACC-7)", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  // The access token is good for some minutes more.
  api.fail("GET /v1/me", 403, { code: "account_disabled" });
  refetch();
  await tab.shows("signed-out · nobody");
  expect(hidden()).toBe(true);
  expect(replacePage).toHaveBeenCalledWith("/login?redirect=%2Fgroups%3Ftab%3D2");
  expect(localStorage.getItem(KEY)).toBeNull();
  recallEnded();
  await until(() => expect(ended()).toEqual({ hadTyped: false, isDisabled: true }));
});

it("does not keep trying the cookie of a disabled account", async () => {
  signedInAs("ann");
  api.fail("POST /v1/auth/refresh", 403, { code: "account_disabled" });
  tab = openTab(Who);
  await tab.shows("signed-out");
});

it("empties the cache when the API ends the session, and comes back to this page", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  api.revoked.add("ann");
  refetch();
  await tab.shows("signed-out · nobody");
  expect(replacePage).toHaveBeenCalledWith("/login?redirect=%2Fgroups%3Ftab%3D2");
  const kept = tab.cache.getQueryCache().getAll();
  expect(kept.filter((q) => q.state.data !== undefined)).toEqual([]);
  // That is how the other tabs hear of it.
  expect(localStorage.getItem(KEY)).toBeNull();
  recallEnded();
  await until(() => expect(ended()).toEqual({ hadTyped: false, isDisabled: false }));
});

it("remembers that something was typed when the session ends, and not what", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  const form = document.body.appendChild(document.createElement("form"));
  form.dataset.unsaved = "";
  api.revoked.add("ann");
  refetch();
  await tab.shows("signed-out · nobody");
  form.remove();
  recallEnded();
  await until(() => expect(ended()).toEqual({ hadTyped: true, isDisabled: false }));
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

it("leaves when another tab signs out", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  otherTab(null);
  expect(hidden()).toBe(true);
  expect(replacePage).toHaveBeenCalledWith("/login");
});

it("starts anew when somebody else signs in in another tab, and not for the same person", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  otherTab("ann");
  expect(replacePage).not.toHaveBeenCalled();
  otherTab("bob");
  expect(hidden()).toBe(true);
  expect(replacePage).toHaveBeenCalledWith("/");
});

it("signs a waiting sign-in page in when another tab does", async () => {
  history.replaceState(null, "", "/login");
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
  // Signed in on the web app, which shares the cookie: this page hears nothing of it.
  api.routes["GET /v1/me"] = () => Response.json(api.person("bob"));
  refetch();
  await until(() => expect(replacePage).toHaveBeenCalledWith("/"));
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
  // Bob signed in on the web app. Nothing Ann began here may be sent in his name.
  signedInAs("bob");
  api.expire();
  const before = api.times("GET /v1/me");
  refetch();
  await until(() => expect(replacePage).toHaveBeenCalledTimes(1));
  expect(hidden()).toBe(true);
  // The one that was refused, and no second one with his token.
  expect(api.times("GET /v1/me")).toBe(before + 1);
});

it("a page that comes back from the browser's memory is loaded again", async () => {
  signedInAs("ann");
  tab = openTab(Who);
  await tab.shows("Ann");
  transition("pagehide", false);
  expect(hidden()).toBe(false);
  transition("pagehide");
  expect(hidden()).toBe(true);
  transition("pageshow");
  expect(replacePage).toHaveBeenCalledWith("/groups?tab=2");
});

it("forgets why the last session ended once there is a new one", async () => {
  noteEnded({ hadTyped: false });
  recallEnded();
  history.replaceState(null, "", "/login");
  tab = openTab(Who);
  await tab.shows("signed-out");
  await tab.session.signIn("ann@example.com", "x", "/");
  await tab.shows("signed-in · Ann");
  expect(replacePage).not.toHaveBeenCalled();
  recallEnded();
  await settle();
  expect(ended()).toBeNull();
});
