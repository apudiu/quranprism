// The frame of the whole app: what is in it, for whom, and that it stays when a page breaks.
import { replacePage } from "@qp/app/page";
import { focusManager } from "@tanstack/solid-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeBrowser, id, listOf, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  at,
  closeApp,
  comeBack,
  dialogShows,
  main,
  nameOf,
  openApp,
  press,
  shows,
  text,
} from "~/lib/testing-app";

vi.mock("@qp/app/page", async (original) => ({
  ...(await original<typeof import("@qp/app/page")>()),
  replacePage: vi.fn(),
}));

const LIST = "GET /v1/admin/groups";
let api: FakeAPI;

beforeEach(() => {
  api = fakeBrowser();
  api.routes[LIST] = () => listOf([{ id: id(1), name: "Editors", permissions: ["group:view"] }]);
  signedInAs("ann");
  vi.mocked(replacePage).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  closeApp();
});

const inFrame = (selector: string, label: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>(`${selector} :is(a, button)`)].find(
    (e) => nameOf(e) === label,
  );
const links = (selector: string): string[] =>
  [...document.querySelectorAll(`${selector} a`)].map((a) => a.getAttribute("href")!);

it("offers what the person may open, and marks where they are (ADM-15)", async () => {
  openApp("/");
  await until(() => expect(links("aside nav")).toEqual(["/groups"]));
  await until(() => expect(links("main")).toContain("/groups"));
  inFrame("aside", "Groups")!.click();
  await shows("Editors");
  expect(inFrame("aside", "Groups")!.getAttribute("aria-current")).toBe("page");
  // Moving on without a page load: the focus goes to the heading of the next page.
  expect(document.activeElement?.tagName).toBe("H1");
});

it("tells somebody who may open nothing, and takes them to the web app (ADM-15)", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  api.permissions.ann = [];
  openApp("/groups");
  await shows("This is for staff");
  expect(text()).toContain("You are signed in as ann@example.com");
  expect(api.times(LIST)).toBe(0);
  expect(replacePage).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(replacePage).toHaveBeenCalledExactlyOnceWith("https://quranprism.test/");
});

it("only says so when the address of the web app leads back here, and never loads itself", async () => {
  vi.stubEnv("VITE_WEB_URL", `${location.origin}/`);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  api.permissions.ann = [];
  openApp("/groups");
  await shows("This is for staff");
  expect(text()).not.toContain("10 seconds");
  expect(main().querySelector("a, button")).toBeNull();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(replacePage).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

it("asks again who it is at each return to the tab, also after a moment", async () => {
  openApp("/groups");
  await shows("Editors");
  const before = api.times("GET /v1/me");
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await until(() => expect(api.times("GET /v1/me")).toBe(before + 1));
  focusManager.setFocused(undefined);
});

it("takes everything away when the API says that the account is disabled (ACC-7)", async () => {
  openApp("/groups");
  await shows("Editors");
  api.fail(LIST, 403, { code: "account_disabled" });
  await comeBack();
  await until(() => expect(replacePage).toHaveBeenCalledWith("/login?redirect=%2Fgroups"));
  await until(() => expect(text()).not.toContain("Editors"));
  document.documentElement.style.visibility = "";
});

it("asks before a sign-out that would lose what was typed", async () => {
  openApp("/groups");
  await shows("Editors");
  const form = main().appendChild(document.createElement("form"));
  form.dataset.unsaved = "";
  inFrame("header", "Account of ann@example.com")!.click();
  await dialogShows("ann@example.com");
  await press("Sign out");
  await dialogShows("Leave without saving?");
  expect(api.times("POST /v1/auth/logout")).toBe(0);
  await press("Leave");
  await until(() => expect(replacePage).toHaveBeenCalledWith("/login"));
  document.documentElement.style.visibility = "";
});

it("stays there when that is asked for", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  api.permissions.ann = [];
  openApp("/");
  await shows("This is for staff");
  await press("Stay here");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(replacePage).not.toHaveBeenCalled();
});

it("takes a page away when its permission goes", async () => {
  api.permissions.ann = ["group:view"];
  openApp("/groups");
  await shows("Editors");
  api.permissions.ann = [];
  api.fail(LIST, 403, { code: "insufficient_permissions" });
  await comeBack();
  await shows("This is for staff");
  expect(text()).not.toContain("Editors");
});

it("says that an address leads nowhere, inside the frame", async () => {
  openApp("/nothing");
  await shows("Not found");
  expect(inFrame("aside", "Groups")).toBeDefined();
  await press("To the start");
  await at("/");
});

it("says when nobody can say who is signed in, and tries again", async () => {
  api.fail("GET /v1/me", 400);
  openApp("/groups");
  await shows("We could not load this.");
  api.routes["GET /v1/me"] = () => Response.json(api.person("ann"));
  await press("Try again");
  await shows("Editors");
});

it("says above the page that the server cannot be reached", async () => {
  api.fail("POST /v1/auth/refresh", 503);
  openApp("/groups");
  await shows("The server could not be reached. You may still be signed in.");
  delete api.routes["POST /v1/auth/refresh"];
  const again = [...document.querySelectorAll<HTMLElement>("[role=alert] button")][0]!;
  again.click();
  await shows("Editors");
  expect(text()).not.toContain("could not be reached");
});

it("signs out from the account menu, and says when that did not work", async () => {
  openApp("/groups");
  await shows("Editors");
  api.fail("POST /v1/auth/logout", 503);
  inFrame("header", "Account of ann@example.com")!.click();
  await dialogShows("ann@example.com");
  await press("Sign out");
  await until(() => expect(text()).toContain("You could not be signed out."));
  expect(replacePage).not.toHaveBeenCalled();
  delete api.routes["POST /v1/auth/logout"];
  await press("Sign out");
  await until(() => expect(replacePage).toHaveBeenCalledWith("/login"));
});

it("has the rest of the navigation and the account under More on a phone", async () => {
  openApp("/", "phone");
  await until(() => expect(links("[data-tab-bar]")).toEqual(["/groups"]));
  inFrame("[data-tab-bar]", "More")!.click();
  await dialogShows("Sign out");
  // Back closes it, and the page stays.
  history.back();
  await until(() => expect(document.querySelector("[role=dialog]")).toBeNull());
  expect(location.pathname).toBe("/");
});

it("switches the theme for this browser", async () => {
  openApp("/groups");
  await shows("Editors");
  inFrame("header", "Account of ann@example.com")!.click();
  await dialogShows("Theme");
  await press("Theme: System");
  await until(() => expect(document.documentElement.dataset.theme).toBe("light"));
  await press("Theme: Light");
  await until(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  await press("Theme: Dark");
});

it("skips to the content", async () => {
  openApp("/groups");
  await shows("Editors");
  inFrame("body", "Skip to content")!.click();
  expect(document.activeElement).toBe(main());
});

it("takes the bar away while the keyboard of a phone is over it", async () => {
  const seen = Object.assign(new EventTarget(), { scale: 1, height: innerHeight });
  vi.stubGlobal("visualViewport", seen);
  openApp("/groups", "phone");
  await shows("Editors");
  const bar = () => document.querySelector("[data-tab-bar]");
  expect(bar()).not.toBeNull();
  const resize = (height: number) => {
    seen.height = height;
    seen.dispatchEvent(new Event("resize"));
  };
  resize(innerHeight - 300);
  await until(() => expect(bar()).toBeNull());
  resize(innerHeight - 60);
  await until(() => expect(bar()).not.toBeNull());
});
