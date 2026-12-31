// Signing up, signing in and a forgotten password, as somebody does it.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { keepToken, readToken } from "~/lib/mail-token";
import { fakeBrowser, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  at,
  closeApp,
  field,
  fill,
  find,
  main,
  openApp,
  press,
  saidUnder,
  settle,
  shows,
  text,
  title,
} from "~/lib/testing-app";

import { requestOf } from "./SignUpPage";

let api: FakeAPI;
let sent: Record<string, unknown>[];

/** Answers and writes down what was sent. */
const answers = (route: string, make: () => Response) => {
  api.routes[route] = async (req) => {
    sent.push((await req.json()) as Record<string, unknown>);
    return make();
  };
};
const refuses = (status: number, code: string, headers?: Record<string, string>) => () =>
  Response.json({ status, code, detail: "words of the API" }, { status, headers });

beforeEach(() => {
  api = fakeBrowser();
  sent = [];
  answers("POST /v1/auth/signup", () =>
    Response.json({ user_id: "ann", verification_sent: true }, { status: 202 }),
  );
  answers("POST /v1/auth/forgot-password", () => new Response(null, { status: 202 }));
});
afterEach(() => {
  closeApp();
  vi.restoreAllMocks();
});

const signUp = async (over: Record<string, string> = {}, agrees = true) => {
  await fill("Name", over.name ?? " Ann ");
  await fill("Email address", over.email ?? "ann@example.com");
  await fill("Password", over.password ?? "eight letters");
  if (agrees) (await field(AGREE)).click();
};
const AGREE = "I am at least 16 years old and accept the terms of use and the privacy policy";
const focused = () => document.activeElement;

it("creates an account in the language of the page, signs in, and leads to the email (ACC-1)", async () => {
  api.unconfirmed.add("ann");
  api.languages.ann = "fr";
  await openApp("/fr/sign-up");
  await title("Créer un compte");
  await fill("Nom", " Ann ");
  await fill("Adresse e-mail", "ann@example.com");
  await fill("Mot de passe", " eight letters ");
  (
    await field(
      "J’ai au moins 16 ans et j’accepte les conditions d’utilisation et la politique de confidentialité",
    )
  ).click();
  await press("Créer le compte");
  await at("/fr/verify-email");
  await shows("ann@example.com");
  expect(sent).toEqual([
    {
      name: "Ann",
      email: "ann@example.com",
      // As it was typed: a blank belongs to a password.
      password: " eight letters ",
      ui_language: "fr",
      tos_accepted: true,
      terms_version: "2026-12-31",
    },
  ]);
  expect(api.times("POST /v1/auth/login")).toBe(1);
});

it("says that listening needs no account, and promises nothing that is not there", async () => {
  await openApp("/en/sign-up");
  await shows("You do not need an account to listen.");
  expect(text()).toContain("your language and settings");
  expect(text()).not.toContain("your bookmarks");
});

it("asks for each consent, never ticked beforehand, and sends nothing without it", async () => {
  await openApp("/en/sign-up");
  expect((await field(AGREE)).checked).toBe(false);
  await signUp({}, false);
  await press("Create account");
  await until(() => expect(focused()?.getAttribute("name")).toBe("tos_accepted"));
  expect(sent).toEqual([]);
});

it("sends a consent only when the box was ticked", () => {
  const fields = new FormData();
  expect(requestOf(fields, "en").tos_accepted).toBe(false);
  fields.set("tos_accepted", "on");
  expect(requestOf(fields, "en").tos_accepted).toBe(true);
});

it("finds a password that is too short or too long before it is sent (ACC-4)", async () => {
  await openApp("/en/sign-up");
  await signUp({ password: "1234567" });
  await press("Create account");
  await saidUnder("Password", "Use at least 8 characters.");
  // 25 letters of Bangla are 75 bytes.
  await fill("Password", "ক".repeat(25));
  await press("Create account");
  await saidUnder("Password", "This password is too long.");
  expect(sent).toEqual([]);
  // Eight signs that are two units each, for a browser.
  await fill("Password", "🌙".repeat(8));
  await press("Create account");
  await until(() => expect(sent).toHaveLength(1));
});

it("says at the field that the address has an account, and keeps what was typed (S29)", async () => {
  answers("POST /v1/auth/signup", refuses(409, "email_taken"));
  await openApp("/en/sign-up");
  await signUp();
  await press("Create account");
  await saidUnder("Email address", "There is an account with this address already.");
  expect((await field("Email address")).value).toBe("ann@example.com");
  expect((await field("Password")).value).toBe("eight letters");
  expect((await field(AGREE)).checked).toBe(true);
  expect(location.pathname).toBe("/en/sign-up");
  expect(api.times("POST /v1/auth/login")).toBe(0);
});

it("creates one account for a double press", async () => {
  let answer!: () => void;
  api.routes["POST /v1/auth/signup"] = () => {
    sent.push({});
    return new Promise((done) => (answer = () => done(Response.json({}, { status: 202 }))));
  };
  await openApp("/en/sign-up");
  await signUp();
  const button = find("Create account")!;
  button.click();
  button.click();
  await until(() => expect(answer).toBeDefined());
  button.click();
  await settle();
  expect(sent).toHaveLength(1);
  answer();
  await at("/en/verify-email");
});

it("goes on to the email also when signing in right after does not work", async () => {
  api.fail("POST /v1/auth/login", 503);
  await openApp("/en/sign-up");
  await signUp();
  await press("Create account");
  await at("/en/verify-email");
  await shows("We sent you an email when you created your account.");
});

it("lets a password manager fill in and save", async () => {
  await openApp("/en/sign-up");
  const kinds = async (...labels: string[]) =>
    Promise.all(labels.map(async (label) => (await field(label)).autocomplete));
  expect(await kinds("Name", "Email address", "Password")).toEqual([
    "name",
    "username",
    "new-password",
  ]);
  expect((await field("Password")).closest("form")!.getAttribute("autocomplete")).toBe("on");
  await openApp("/en/sign-in");
  expect(await kinds("Email address", "Password")).toEqual(["username", "current-password"]);
  expect((await field("Password")).closest("form")!.getAttribute("method")).toBe("post");
  await press("Show");
  expect((await field("Password")).type).toBe("text");
});

const signIn = async (password = "x") => {
  await fill("Email address", "ann@example.com");
  await fill("Password", password);
  await press("Sign in");
};

it("signs in and goes back to where somebody was", async () => {
  await openApp("/en/sign-in?to=%2Fen%2Fsearch%3Fq%3D2");
  await signIn();
  await at("/en/search?q=2");
});

it("ends a link that somebody opened in this tab before (ACC-2)", async () => {
  await openApp("/en/sign-in");
  keepToken("/verify-email", "of-somebody-else");
  await signIn();
  await at("/en");
  expect(readToken("/verify-email")).toBeUndefined();
});

it.each(["https://evil.example", "//evil.example/en/search", "/\\evil.example"])(
  "never goes to another site after signing in: %s",
  async (address) => {
    await openApp(`/en/sign-in?${new URLSearchParams({ to: address }).toString()}`);
    await signIn();
    await at("/en");
    expect(location.host).not.toContain("evil");
  },
);

it("goes on at once for whoever is signed in already", async () => {
  signedInAs("ann");
  await openApp("/en/sign-in?to=%2Fen%2Fsearch");
  await at("/en/search");
  await openApp("/en/sign-up");
  await at("/en");
  expect(api.times("POST /v1/auth/login")).toBe(0);
});

it("does not tell a wrong password from an address without an account", async () => {
  answers("POST /v1/auth/login", refuses(401, "invalid_credentials"));
  await openApp("/en/sign-in");
  await signIn();
  await saidUnder("Password", "The email address or the password is wrong.");
  expect((await field("Email address")).value).toBe("ann@example.com");
  expect(text()).not.toMatch(/no account with|unknown/i);
});

it("says how long signing in has to wait, and can be used again after that (ACC-9)", async () => {
  answers("POST /v1/auth/login", refuses(429, "account_locked", { "Retry-After": "900" }));
  await openApp("/en/sign-in");
  await signIn();
  await shows("Too many wrong passwords.");
  await shows("Try again in 15 minutes.");
  expect((find("Sign in", main()) as HTMLButtonElement).disabled).toBe(true);
  const later = Date.now() + 901_000;
  vi.spyOn(Date, "now").mockImplementation(() => later);
  await until(() => expect((find("Sign in", main()) as HTMLButtonElement).disabled).toBe(false));
  expect(text()).not.toContain("Try again in");
});

it("locks the address that was typed, and no other", async () => {
  answers("POST /v1/auth/login", refuses(429, "account_locked", { "Retry-After": "900" }));
  await openApp("/en/sign-in");
  await signIn();
  await shows("Too many wrong passwords.");
  const isShut = () => (find("Sign in", main()) as HTMLButtonElement).disabled;
  expect(isShut()).toBe(true);
  await fill("Email address", "bea@example.com");
  await until(() => expect(isShut()).toBe(false));
  expect(text()).not.toMatch(/Too many|Try again in/);
  // The same one, for the API as well.
  await fill("Email address", " Ann@Example.com");
  await until(() => expect(isShut()).toBe(true));
  await shows("Try again in 15 minutes.");
  answers("POST /v1/auth/login", refuses(429, "rate_limited", { "Retry-After": "120" }));
  await fill("Email address", "bea@example.com");
  await press("Sign in");
  await shows("Try again in 2 minutes.");
  // That one is about the network, and not about an address.
  await fill("Email address", "cem@example.com");
  await settle();
  expect(isShut()).toBe(true);
});

it.each([
  [403, "account_disabled", "This account is disabled."],
  [503, "unavailable", "The server is busy."],
])("tells %s %s apart", async (status, code, words) => {
  answers("POST /v1/auth/login", refuses(status, code));
  await openApp("/en/sign-in");
  await signIn();
  await shows(words);
  expect(text()).not.toContain("is wrong");
});

it("tells no network apart from a wrong password", async () => {
  api.routes["POST /v1/auth/login"] = () => Promise.reject(new TypeError("Failed to fetch"));
  await openApp("/en/sign-in");
  await signIn();
  await shows("could not be reached");
});

it("sends one request for a double press on signing in", async () => {
  let answer!: () => void;
  api.routes["POST /v1/auth/login"] = () =>
    new Promise((done) => (answer = () => done(refuses(401, "invalid_credentials")())));
  await openApp("/en/sign-in");
  await fill("Email address", "ann@example.com");
  await fill("Password", "x");
  const button = find("Sign in", main())!;
  button.click();
  button.click();
  await until(() => expect(answer).toBeDefined());
  expect(api.times("POST /v1/auth/login")).toBe(1);
  answer();
  await shows("is wrong");
});

it("says the same for every address after a forgotten password (ACC-3)", async () => {
  const said: string[] = [];
  for (const name of ["ann", "nobody"]) {
    await openApp("/en/forgot-password");
    await title("Choose a new password");
    await fill("Email address", `${name}@example.com`);
    await press("Send the link");
    await title("Look in your email");
    await until(() => expect(focused()?.textContent).toBe("Look in your email"));
    said.push(main().textContent.replaceAll(name, "X"));
  }
  expect(said[0]).toBe(said[1]);
  expect(said[0]).toContain("If there is an account for X@example.com");
  expect(sent).toEqual([{ email: "ann@example.com" }, { email: "nobody@example.com" }]);
});

it("sends the email again after a minute, and another address can be used", async () => {
  await openApp("/en/forgot-password");
  await fill("Email address", "ann@example.con");
  await press("Send the link");
  await shows("You can send it again in");
  expect((find("Send the email again") as HTMLButtonElement).disabled).toBe(true);
  const later = Date.now() + 61_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => later);
  await press("Send the email again");
  await shows("Sent. It can take a few minutes");
  expect(sent).toHaveLength(2);
  // And a minute again: only the link in the last one works.
  await shows("You can send it again in 60 seconds.");
  expect((find("Send the email again") as HTMLButtonElement).disabled).toBe(true);
  clock.mockRestore();
  await press("Use another address");
  await title("Choose a new password");
  expect((await field("Email address")).value).toBe("");
});

it("says how long to wait when the API has had enough", async () => {
  answers(
    "POST /v1/auth/forgot-password",
    refuses(429, "too_many_requests", { "Retry-After": "120" }),
  );
  await openApp("/en/forgot-password");
  await fill("Email address", "ann@example.com");
  await press("Send the link");
  await shows("Try again in 2 minutes.");
});

it("passes the way back on from signing in to signing up", async () => {
  await openApp("/en/sign-in?to=%2Fen%2Fsearch");
  await until(() =>
    expect(find("Create one")?.getAttribute("href")).toBe("/en/sign-up?to=%2Fen%2Fsearch"),
  );
});

it("leaves a token of a link alone that is for another page", async () => {
  keepToken("/reset-password", "secret");
  await openApp("/en/sign-in");
  await settle();
  expect(text()).not.toContain("secret");
});
