// The sign-in page in the whole app.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeBrowser, listOf, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  at,
  closeApp,
  field,
  fill,
  main,
  openApp,
  press,
  saidUnder,
  shows,
} from "~/lib/testing-app";

let api: FakeAPI;

beforeEach(() => {
  api = fakeBrowser();
  api.routes["GET /v1/admin/groups"] = () => listOf([{ id: "1", name: "Editors" }]);
});
afterEach(closeApp);

const signIn = async (): Promise<void> => {
  await fill("Email address", "ann@example.com");
  await fill("Password", "a good password");
  await press("Sign in");
};

it("signs in, and goes where the person was going", async () => {
  openApp("/login?redirect=%2Fgroups");
  await signIn();
  await at("/groups");
  await shows("Editors");
  expect(document.title).toBe("Groups · quranprism admin");
});

it("goes nowhere else than into this app", async () => {
  openApp("/login?redirect=//evil.example/groups");
  await signIn();
  await at("/");
});

it("goes on at once for somebody who is signed in already", async () => {
  signedInAs("ann");
  openApp("/login?redirect=%2Fgroups");
  await at("/groups");
});

it("says at the password that one of the two is wrong, and keeps both", async () => {
  api.fail("POST /v1/auth/login", 401, { code: "invalid_credentials" });
  openApp("/login");
  await signIn();
  await saidUnder("Password", "Email or password is wrong.");
  expect((await field("Email address")).value).toBe("ann@example.com");
  expect((await field("Password")).value).toBe("a good password");
  // That was an answer, not the end of a session.
  expect(location.pathname).toBe("/login");
});

it("counts down after too many tries, and lets nobody try before (ACC-9)", async () => {
  api.fail("POST /v1/auth/login", 429, { code: "account_locked" }, { "Retry-After": "2" });
  openApp("/login");
  await signIn();
  await shows("Try again in 2 s.");
  const button = () => main().querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(button().disabled).toBe(true);
  await until(() => expect(button().disabled).toBe(false));
});

it("asks the browser to fill it in, and leads to a new password on the web app", async () => {
  openApp("/login");
  expect((await field("Email address")).autocomplete).toBe("username");
  expect((await field("Password")).autocomplete).toBe("current-password");
  const link = [...main().querySelectorAll("a")].find((a) => a.textContent === "Forgot password?");
  expect(link?.getAttribute("href")).toBe("https://quranprism.test/forgot-password");
});

it("says why somebody who had a session is here", async () => {
  sessionStorage.setItem("qp.admin.ended", JSON.stringify({ hadTyped: true }));
  openApp("/login");
  await shows("What you had typed and not saved yet is gone");
});

it("says that the account was disabled, and what became of the text (ACC-7)", async () => {
  sessionStorage.setItem("qp.admin.ended", JSON.stringify({ hadTyped: true, isDisabled: true }));
  openApp("/login");
  await shows("This account has been disabled, and you are signed out. What you had typed");
});

it("says that a sign-out was not confirmed, and tries it again", async () => {
  localStorage.setItem("qp.admin.left-open", "1");
  signedInAs("ann");
  api.routes["POST /v1/auth/logout"] = () => Promise.reject(new TypeError("Failed to fetch"));
  openApp("/login");
  await shows("so this could not be confirmed");
  expect(api.asked).toEqual([]);
  await press("Try again");
  await shows("The server did not answer in time.");
  delete api.routes["POST /v1/auth/logout"];
  await press("Try again");
  await shows("You are signed out.");
  expect(main().parentElement?.textContent).not.toContain("could not be confirmed");
  expect(api.cookie).toBeUndefined();
});

it("offers no new password when the address of the web app leads here", async () => {
  vi.stubEnv("VITE_WEB_URL", location.origin);
  openApp("/login");
  await shows("Sign in");
  expect(main().querySelector("a")).toBeNull();
  vi.unstubAllEnvs();
});

it("waits with the button while a session may still turn up", async () => {
  let answer!: (res: Response) => void;
  api.routes["POST /v1/auth/refresh"] = () => new Promise((done) => (answer = done));
  openApp("/login");
  await shows("Sign in");
  const button = main().querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(button.disabled).toBe(true);
  answer(Response.json({}, { status: 401 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
});
