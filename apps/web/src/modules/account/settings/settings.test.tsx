// The settings, and what the frame says of an address that is not confirmed.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeBrowser, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  at,
  closeApp,
  dialogShows,
  field,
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
let emails: Record<string, boolean>;
const PREFERENCES = "/v1/me/notification-preferences";

const answers = (route: string, make: (body: never) => Response) => {
  api.routes[route] = async (req) => {
    const body: unknown = await req.json().catch(() => undefined);
    sent.push([route, body]);
    return make(body as never);
  };
};
const ok = () => new Response(null, { status: 204 });

beforeEach(() => {
  api = fakeBrowser();
  sent = [];
  emails = {
    playlist_shared_to_you: true,
    playlist_reciter_unavailable: true,
    // One that this app does not know yet.
    something_new: true,
  };
  api.routes[`GET ${PREFERENCES}`] = () =>
    Response.json({ items: Object.entries(emails).map(([type, email]) => ({ type, email })) });
});
afterEach(() => {
  closeApp();
  vi.restoreAllMocks();
});

it("gives a guest the language, and asks the API for nothing", async () => {
  await openApp("/en/settings");
  await shows("You are not signed in. You do not need an account to listen.");
  expect(find("Sign in", main())?.getAttribute("href")).toBe("/en/sign-in?to=%2Fen%2Fsettings");
  find("Français", main())!.click();
  await at("/fr/settings");
  await title("Réglages");
  expect(api.asked.filter((one) => one.includes("/v1/"))).toEqual([]);
});

it("changes the name", async () => {
  signedInAs("ann");
  answers("PATCH /v1/me", (body: { name: string }) => {
    const me = { ...api.person("ann"), ...body };
    api.routes["GET /v1/me"] = () => Response.json(me);
    return Response.json(me);
  });
  await openApp("/en/settings");
  await press("Change your name");
  await dialogShows("Change your name");
  expect((await field("Name")).value).toBe("Ann");
  await fill("Name", " Anna ");
  await press("Save");
  await noDialog();
  await shows("Name saved");
  expect(sent).toEqual([["PATCH /v1/me", { name: "Anna" }]]);
  await until(() => expect(main().textContent).toContain("Anna"));
});

it("says what the name waits for, and offers to send the email again (ACC-2)", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  await openApp("/en/settings");
  await shows("Not confirmed yet.");
  await press("Change your name");
  await dialogShows("Confirm your email address first");
  await until(() => expect(find("Send the email again")).toBeDefined());
});

it("changes the password, and tells a password manager whose it is", async () => {
  signedInAs("ann");
  answers("POST /v1/auth/change-password", () =>
    Response.json({ status: 422, code: "password_mismatch", detail: "x" }, { status: 422 }),
  );
  await openApp("/en/settings");
  await press("Change the password");
  await dialogShows("You are then signed out on your other devices");
  const now = await fill("Current password", "old");
  await fill("New password", "a new password");
  const user = now.closest("form")!.querySelector<HTMLInputElement>("[autocomplete=username]")!;
  expect(user.value).toBe("ann@example.com");
  expect([now.autocomplete, (await field("New password")).autocomplete]).toEqual([
    "current-password",
    "new-password",
  ]);
  await press("Save password");
  await saidUnder("Current password", "This is not your current password.");
  expect((await field("New password")).value).toBe("a new password");
  answers("POST /v1/auth/change-password", ok);
  await press("Save password");
  await noDialog();
  expect(sent.at(-1)?.[1]).toEqual({ current_password: "old", new_password: "a new password" });
});

it("shows a new address that waits, and can call it off", async () => {
  signedInAs("ann");
  const me = api.person("ann");
  api.routes["GET /v1/me"] = () => Response.json({ ...me, pending_email: "anna@example.com" });
  answers("POST /v1/auth/cancel-email-change", () => {
    api.routes["GET /v1/me"] = () => Response.json(me);
    return ok();
  });
  await openApp("/en/settings");
  await shows("Changing to anna@example.com. Open the links in the emails that we sent to both");
  await press("Keep the old address");
  await until(() => expect(text()).not.toContain("anna@example.com"));
  expect(sent).toHaveLength(1);
});

it("saves each choice of emails as it is pressed (NOT-12)", async () => {
  signedInAs("ann");
  const route = `PUT ${PREFERENCES}/playlist_shared_to_you`;
  answers(route, ({ email }: { email: boolean }) => {
    emails.playlist_shared_to_you = email;
    return ok();
  });
  await openApp("/en/settings");
  const NAME = "Somebody shares a playlist with you";
  const box = () => main().querySelectorAll<HTMLElement>("[role=switch]");
  await until(() => expect(box()).toHaveLength(2));
  expect(main().textContent).toContain(NAME);
  expect(main().textContent).not.toContain("something_new");
  box()[0]!.click();
  await until(() => expect(sent).toEqual([[route, { email: false }]]));
  await until(() => expect(emails.playlist_shared_to_you).toBe(false));
  api.fail(route, 503);
  await settle(100);
  box()[0]!.click();
  await shows("Not saved. The server is busy.");
});

it("signs out here, and everywhere only after a question", async () => {
  signedInAs("ann");
  answers("POST /v1/auth/logout-everywhere", ok);
  await openApp("/en/settings");
  await press("Sign out everywhere");
  await dialogShows("Sign out on every device?");
  expect(sent).toEqual([]);
  await press("Sign out everywhere");
  await at("/en");
  expect(sent).toHaveLength(1);
  signedInAs("ann");
  await openApp("/en/settings");
  await press("Sign out here");
  await at("/en");
  expect(api.times("POST /v1/auth/logout")).toBe(1);
});

it("is still signed in when signing out everywhere did not work", async () => {
  signedInAs("ann");
  api.fail("POST /v1/auth/logout-everywhere", 503);
  await openApp("/en/settings");
  await press("Sign out everywhere");
  await dialogShows("Sign out on every device?");
  await press("Sign out everywhere");
  await shows("The server is busy.");
  expect(location.pathname).toBe("/en/settings");
});

const NOTICE = "Your email address is not confirmed yet. You can listen as usual.";

it("mentions once after a sign-in what waits for the confirmation, and never on a page of the account", async () => {
  signedInAs("ann");
  api.unconfirmed.add("ann");
  await openApp("/en/settings");
  await shows("Not confirmed yet.");
  expect(text()).not.toContain(NOTICE);
  await openApp("/en");
  await shows(NOTICE);
  // It asks for nothing, and takes the focus from nobody.
  expect(document.activeElement?.textContent ?? "").not.toMatch(/^Confirm it now$/);
  await openApp("/en/search");
  await settle(300);
  expect(text()).not.toContain(NOTICE);
  signedInAs("ann");
  await openApp("/en");
  await shows(NOTICE);
});

it("says nothing of it to whoever has confirmed, or is a guest", async () => {
  signedInAs("ann");
  await openApp("/en");
  await until(() => expect(api.times("GET /v1/me")).toBe(1));
  await settle(300);
  expect(text()).not.toContain(NOTICE);
});
