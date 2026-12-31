// The pages that the links in our mails lead to.
import { focusManager } from "@tanstack/solid-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { dropToken, keepToken, readToken } from "~/lib/mail-token";
import { fakeBrowser, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  closeApp,
  dialogShows,
  fill,
  find,
  main,
  noDialog,
  openApp,
  press,
  saidUnder,
  settle,
  shows,
  text,
  title,
} from "~/lib/testing-app";

let api: FakeAPI;
let sent: [route: string, body: unknown][];

const answers = (route: string, make: () => Response | Promise<Response>) => {
  api.routes[route] = async (req) => {
    sent.push([route, await req.json()]);
    return make();
  };
};
const ok = () => new Response(null, { status: 204 });
const refuses = (status: number, code: string) => () =>
  Response.json({ status, code, detail: "words of the API" }, { status });
const DEAD = refuses(400, "invalid_token");
const VERIFY = "POST /v1/auth/verify-email";
const CHANGE = "POST /v1/auth/confirm-email-change";
const RESET = "POST /v1/auth/reset-password";

beforeEach(() => {
  api = fakeBrowser();
  sent = [];
  answers("POST /v1/auth/resend-verification", () => new Response(null, { status: 202 }));
});
afterEach(() => {
  closeApp();
  vi.restoreAllMocks();
});

/** As the small page before the app leaves it behind. */
const openLink = async (path: string, language = "en") => {
  keepToken(path, "SECRET-1");
  await openApp(`/${language}${path}`);
};
const focused = () => document.activeElement?.textContent;

it.each([
  ["/verify-email", "Confirm address"],
  ["/confirm-email-change", "Confirm change"],
  ["/reset-password", "Save password"],
])("changes nothing when %s is opened, and shows the token nowhere", async (path, button) => {
  await openLink(path);
  await until(() => expect(find(button)).toBeDefined());
  await settle(200);
  expect(sent).toEqual([]);
  expect(document.documentElement.outerHTML).not.toContain("SECRET-1");
  expect(location.href).not.toContain("SECRET-1");
});

it("confirms an address with one press, for whoever is signed in nowhere (ACC-2)", async () => {
  answers(VERIFY, ok);
  await openLink("/verify-email");
  await title("Confirm your email address");
  const button = await until(() => {
    expect(find("Confirm address")).toBeDefined();
    return find("Confirm address")!;
  });
  button.click();
  button.click();
  await title("Your address is confirmed");
  await until(() => expect(focused()).toBe("Your address is confirmed"));
  expect(sent).toEqual([[VERIFY, { token: "SECRET-1" }]]);
  expect(readToken("/verify-email")).toBeUndefined();
  expect(find("Sign in", main())?.getAttribute("href")).toBe("/en/sign-in");
});

it("confirms the account that is open, and leads on to listening", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  answers(VERIFY, () => {
    api.unconfirmed.delete("ann");
    return ok();
  });
  await openLink("/verify-email");
  await press("Confirm address");
  await title("Your address is confirmed");
  await until(() => expect(find("Go to the Surahs", main())).toBeDefined());
  await settle(100);
  expect(text()).not.toContain("another account");
});

it("says so when the link was for another account than the open one", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  answers(VERIFY, ok);
  await openLink("/verify-email");
  await shows("Confirm address");
  await until(() => expect(api.times("GET /v1/me")).toBeGreaterThan(0));
  await settle();
  await press("Confirm address");
  await shows("The link was for another account. Here you are signed in as ann@example.com.");
});

it("explains a link that does not work, and sends a new one to a guest without a word about accounts", async () => {
  answers(VERIFY, DEAD);
  await openLink("/verify-email");
  await press("Confirm address");
  await title("This link does not work any more");
  expect(readToken("/verify-email")).toBeUndefined();
  await fill("Email address", "nobody@example.com");
  await press("Send a new email");
  await shows("If an account with the address nobody@example.com is waiting to be confirmed");
  expect(sent.at(-1)).toEqual([
    "POST /v1/auth/resend-verification",
    { email: "nobody@example.com" },
  ]);
});

it("says that all is well when the link was used on another device meanwhile", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  answers(VERIFY, () => {
    api.unconfirmed.delete("ann");
    return DEAD();
  });
  await openLink("/verify-email");
  await until(() => expect(api.times("GET /v1/me")).toBe(1));
  await settle();
  await press("Confirm address");
  await title("Your address is confirmed");
  await shows("This link was used already, and your address is confirmed.");
});

it("keeps the link when there is no network, and tries it again", async () => {
  api.routes[VERIFY] = () => Promise.reject(new TypeError("Failed to fetch"));
  await openLink("/verify-email");
  await press("Confirm address");
  await shows("The address was not confirmed. The server could not be reached.");
  expect(readToken("/verify-email")).toBe("SECRET-1");
  answers(VERIFY, ok);
  await press("Confirm address");
  await title("Your address is confirmed");
});

it("keeps the link while the language changes, and forgets it when the page is left", async () => {
  await openLink("/verify-email");
  await shows("Confirm address");
  find("Français")!.click();
  await title("Confirmer votre adresse e-mail");
  expect(readToken("/verify-email")).toBe("SECRET-1");
  await until(() => expect(find("Confirmer l’adresse")).toBeDefined());
  find("Sourates")!.click();
  await until(() => expect(location.pathname).toBe("/fr"));
  await until(() => expect(readToken("/verify-email")).toBeUndefined());
});

it("leads whoever has just signed up to the email, and lets them put a wrong address right", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  await openApp("/en/verify-email");
  await title("Look in your email");
  await shows("We sent an email to ann@example.com.");
  answers("POST /v1/auth/change-email", refuses(422, "password_mismatch"));
  await press("The address is wrong");
  await dialogShows("Change the email address");
  // Nobody confirmed the old one, so only the new one is asked.
  await dialogShows("We send a link to the new address.");
  await fill("New email address", "anna@example.com");
  await fill("Current password", "wrong");
  await press("Send the link");
  await saidUnder("Current password", "This is not your current password.");
  const me = api.person("ann");
  api.routes["GET /v1/me"] = () => Response.json({ ...me, pending_email: "anna@example.com" });
  answers("POST /v1/auth/change-email", () => new Response(null, { status: 202 }));
  await press("Send the link");
  await noDialog();
  await shows("We sent an email to anna@example.com.");
  expect(sent.at(-1)?.[1]).toEqual({ new_email: "anna@example.com", current_password: "wrong" });
});

it("goes on by itself when the address was confirmed on the phone", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  await openApp("/en/verify-email");
  await title("Look in your email");
  api.unconfirmed.delete("ann");
  const later = Date.now() + 3_600_000;
  vi.spyOn(Date, "now").mockImplementation(() => later);
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await title("Your address is confirmed");
  focusManager.setFocused(undefined);
});

it("saves a new password once, and ends the session that is open here (ACC-3)", async () => {
  signedInAs("ann");
  answers(RESET, () => {
    api.revoked.add("ann");
    return ok();
  });
  await openLink("/reset-password");
  await fill("New password", "short");
  await press("Save password");
  await saidUnder("New password", "Use at least 8 characters.");
  expect(sent).toEqual([]);
  await fill("New password", "a new password");
  await press("Save password");
  await title("Your new password is saved");
  expect(sent).toEqual([[RESET, { token: "SECRET-1", new_password: "a new password" }]]);
  await until(() => expect(find("Sign in", main())).toBeDefined());
  expect(text()).not.toContain("another account");
});

it("asks about the open session after a new password, whose access lasts some minutes more", async () => {
  signedInAs("ann");
  answers(RESET, () => {
    // Only the next access is refused. The one that is here still reads who that is.
    api.routes["POST /v1/auth/refresh"] = refuses(401, "not_authenticated");
    return ok();
  });
  await openLink("/reset-password");
  await until(() => expect(api.times("GET /v1/me")).toBeGreaterThan(0));
  await settle();
  await fill("New password", "a new password");
  await press("Save password");
  await title("Your new password is saved");
  await until(() => expect(find("Sign in", main())).toBeDefined());
});

it("forgets the link when the browser brings the page back as it was left", async () => {
  await openLink("/verify-email");
  await shows("Confirm address");
  dropToken();
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await title("Look in your email");
  expect(find("Confirm address")).toBeUndefined();
});

it("says whose password it was not", async () => {
  signedInAs("ann");
  answers(RESET, ok);
  await openLink("/reset-password");
  await until(() => expect(api.times("GET /v1/me")).toBeGreaterThan(0));
  await settle();
  await fill("New password", "a new password");
  await press("Save password");
  await shows("Here you are signed in as ann@example.com.");
});

it("leads from a dead link for a password to a new one", async () => {
  answers(RESET, DEAD);
  await openLink("/reset-password");
  await fill("New password", "a new password");
  await press("Save password");
  await title("This link does not work any more");
  expect(find("Get a link")?.getAttribute("href")).toBe("/en/forgot-password");
  await openApp("/en/reset-password");
  await shows("To choose a new password you need a link from us.");
});

it.each([
  [true, "The address is changed"],
  [false, "One more confirmation"],
])("tells whether the other address still has to agree: changed is %s", async (changed, words) => {
  answers(CHANGE, () => Response.json({ changed }));
  await openLink("/confirm-email-change");
  await press("Confirm change");
  await title(words);
  expect(sent).toEqual([[CHANGE, { token: "SECRET-1" }]]);
});

it("explains a change that cannot be made any more", async () => {
  answers(CHANGE, refuses(409, "email_taken"));
  await openLink("/confirm-email-change");
  await press("Confirm change");
  await shows("Another account uses this address by now.");
  answers(CHANGE, DEAD);
  await press("Confirm change");
  await title("This link does not work any more");
  expect(find("Open the settings")?.getAttribute("href")).toBe("/en/settings");
});
