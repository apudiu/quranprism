// The app as somebody uses it: pages, languages, the menus, and the player that outlives them.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeBrowser, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  at,
  closeApp,
  dialog,
  dialogShows,
  find,
  main,
  noDialog,
  openApp,
  press,
  settle,
  shows,
} from "~/lib/testing-app";
import * as list from "~/lib/surahs";

let api: FakeAPI;

beforeEach(() => {
  api = fakeBrowser();
});
afterEach(() => {
  closeApp();
  vi.restoreAllMocks();
});

const title = (what: string) =>
  until(() => expect(main().querySelector("h1")?.textContent).toBe(what));
const footer = () => document.querySelector("footer")!;
const player = () => document.querySelector<HTMLElement>("[data-player]")!;
/** Presses a language in the footer, which has them on every page. */
const choose = (name: string) => find(name, footer())!.click();

const SURAHS = "Listen to the Quran in your language";

it("lists the Surahs with their Arabic name and their meaning (LOC-6)", async () => {
  await openApp("/en");
  await title(SURAHS);
  await until(() => expect(main().querySelectorAll("ol li")).toHaveLength(114));
  const second = main().querySelectorAll("ol li")[1]!;
  expect(second.textContent).toBe("2Al-BaqarahThe Cowالبقرة");
  const arabic = second.querySelector("[lang=ar]")!;
  expect(arabic.textContent).toBe("البقرة");
  expect(arabic.getAttribute("dir")).toBe("rtl");
});

it("never makes the player anew: not for a page, a language, or a page that breaks", async () => {
  await openApp("/en");
  await title(SURAHS);
  const it = player();
  await until(() => expect(it.dataset.made).toBeDefined());
  const made = it.dataset.made;
  const still = () => {
    expect(player()).toBe(it);
    expect(it.isConnected).toBe(true);
    expect(it.dataset.made).toBe(made);
    expect(document.querySelectorAll("[data-player]")).toHaveLength(1);
  };

  find("Search")!.click();
  await title("Search");
  still();
  choose("فارسی");
  await title("جست‌وجو");
  still();
  history.back();
  await title("قرآن را به زبان خود بشنوید");
  still();

  // A page that breaks.
  const broken = vi.spyOn(list, "findSurahs").mockImplementation(() => {
    throw new Error("the page broke");
  });
  find("جست‌وجو")!.click();
  await title("مشکلی پیش آمد");
  still();
  broken.mockRestore();
  await press("تلاش دوباره");
  await title("جست‌وجو");
  still();

  // An address without a page.
  history.pushState(null, "", "/fa/nothing");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await title("صفحه پیدا نشد");
  still();
  choose("English");
  await title("Not found");
  still();
  closeApp(["Error: the page broke"]);
});

it("shows the same page in another language, without another step in the history (LOC-4)", async () => {
  await openApp("/en/search?q=baqarah#top");
  await title("Search");
  const steps = history.length;
  choose("Français");
  await title("Rechercher");
  await shows("La Vache");
  await until(() =>
    expect(location.pathname + location.search + location.hash).toBe("/fr/search?q=baqarah#top"),
  );
  expect(history.length).toBe(steps);
  expect(localStorage.getItem("qp.web.language")).toBe("fr");
  expect(find("Français", footer())!.getAttribute("aria-current")).toBe("true");
  // Nobody has an account here to keep it with.
  expect(api.asked.filter((one) => one.startsWith("PATCH"))).toEqual([]);
});

it("leaves a language in a new tab to the browser", async () => {
  await openApp("/en");
  await title(SURAHS);
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  const link = find("Français", footer())!;
  // jsdom would follow it.
  document.addEventListener("click", (e) => e.preventDefault(), { once: true });
  link.dispatchEvent(click);
  await settle();
  expect(location.pathname).toBe("/en");
  expect(link.getAttribute("href")).toBe("/fr");
  expect(localStorage.getItem("qp.web.language")).toBeNull();
});

it("keeps the language when Back leads to an address from before the choice", async () => {
  await openApp("/en");
  await title(SURAHS);
  history.pushState(null, "", "/bn/search");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await title("Search");
  await at("/en/search");
  // Reading a page is no choice.
  expect(localStorage.getItem("qp.web.language")).toBeNull();
});

it("shows the last of two languages that were pressed at once", async () => {
  await openApp("/en");
  await title(SURAHS);
  const i18n = await import("~/lib/i18n");
  const show = i18n.showLanguage;
  // The texts of the first come last.
  vi.spyOn(i18n, "showLanguage").mockImplementationOnce(async (...wanted) => {
    await settle(150);
    return show(...wanted);
  });
  choose("Français");
  choose("বাংলা");
  await at("/bn");
  await title("আপনার ভাষায় কুরআন শুনুন");
  await settle(300);
  expect(location.pathname).toBe("/bn");
  expect(document.querySelector("h1")!.textContent).toBe("আপনার ভাষায় কুরআন শুনুন");
  expect(localStorage.getItem("qp.web.language")).toBe("bn");
});

it("keeps a choice with the account of whoever has one", async () => {
  signedInAs("ann");
  let kept: unknown;
  api.routes["PATCH /v1/me"] = async (req) => {
    kept = await req.json();
    return Response.json(api.person("ann"));
  };
  localStorage.setItem("qp.web.language", "en");
  await openApp("/en");
  await until(() => expect(api.times("GET /v1/me")).toBe(1));
  await settle(100);
  choose("বাংলা");
  await until(() => expect(kept).toEqual({ ui_language: "bn" }));
  await at("/bn");
});

it("takes the language of the account on a new device, and not over a choice", async () => {
  signedInAs("ann");
  api.languages.ann = "fa";
  await openApp("/en");
  await at("/fa");
  await title("قرآن را به زبان خود بشنوید");

  localStorage.setItem("qp.web.language", "en");
  const before = api.times("GET /v1/me");
  await openApp("/en");
  await until(() => expect(api.times("GET /v1/me")).toBeGreaterThan(before));
  await settle(100);
  expect(location.pathname).toBe("/en");
});

it("has the menu of the account, with the theme and the languages", async () => {
  signedInAs("ann");
  await openApp("/en");
  await until(() => expect(find("Account of Ann")).toBeDefined());
  await press("Account of Ann");
  await until(() => expect(dialog()?.textContent).toContain("ann@example.com"));
  expect(dialog()!.textContent).toContain("Theme");
  await press("Sign out");
  await until(() => expect(find("Account", document.querySelector("header")!)).toBeDefined());
  expect(main().querySelector("h1")?.textContent).toBe(SURAHS);
});

it("says when nobody confirmed a sign-out, on every page until somebody does", async () => {
  signedInAs("ann");
  api.routes["POST /v1/auth/logout"] = () => Promise.reject(new TypeError("Failed to fetch"));
  await openApp("/en");
  await until(() => expect(find("Account of Ann")).toBeDefined());
  await press("Account of Ann");
  await press("Sign out");
  await shows("the server did not answer, so this could not be confirmed");
  // The menu is out of the way.
  await noDialog();
  expect(find("Account", document.querySelector("header")!)).toBeDefined();
  // Also the next time, for whoever comes then.
  await openApp("/en/search");
  await shows("Try again before somebody else uses this browser");
  await press("Try again");
  await shows("The server did not answer");
  delete api.routes["POST /v1/auth/logout"];
  await press("Try again");
  await shows("You are signed out.");
  expect(document.body.textContent).not.toContain("could not be confirmed");
});

it("says so when somebody could not be signed out, and they still are", async () => {
  signedInAs("ann");
  api.fail("POST /v1/auth/logout", 503);
  await openApp("/en");
  await until(() => expect(find("Account of Ann")).toBeDefined());
  await press("Account of Ann");
  await press("Sign out");
  await until(() => expect(dialog()?.textContent).toContain("could not be signed out"));
  expect(find("Account of Ann", document)).toBeDefined();
});

it("opens the menu of a phone, chooses there, and gives the focus back", async () => {
  await openApp("/en", "phone");
  await title(SURAHS);
  await press("More");
  await dialogShows("Menu");
  await press("Français");
  await noDialog();
  await title("Écoutez le Coran dans votre langue");
  await until(() => expect(document.activeElement?.textContent).toBe("Plus"));
});

it("shows a reader of Persian no Latin letters, and still finds a Surah by them (S52)", async () => {
  await openApp("/en/search?q=baqa");
  await shows("Al-Baqarah");
  expect(main().textContent).toContain("البقرة");
  await openApp("/fa/search?q=baqa");
  await shows("البقرة");
  const row = document.querySelector("main ol li")!;
  expect(row.textContent).toBe("۲البقرةگاو");
  expect(row.querySelector("[lang=ar]")!.textContent).toBe("البقرة");
  await openApp("/fa");
  await shows("الناس");
  expect(document.querySelector("main ol")!.textContent).not.toMatch(/[a-z]/i);
});

it("searches from the header, by an address that can be sent on", async () => {
  await openApp("/en");
  await title(SURAHS);
  const field = document.querySelector<HTMLInputElement>("header input[type=search]")!;
  field.value = "2:255";
  field.form!.requestSubmit();
  await at("/en/search?q=2%3A255");
  await shows("1 Surah");
  expect(main().querySelector("li")?.textContent).toContain("2:255");
  await until(() => expect(document.activeElement?.textContent).toBe("Search"));
});

it("says that nothing was found", async () => {
  await openApp("/en/search?q=nothing+at+all");
  await shows("0 Surahs");
  await shows("Nothing was found");
});

it("stays in its language when the other one cannot be had, and says so", async () => {
  await openApp("/en");
  await title(SURAHS);
  const i18n = await import("~/lib/i18n");
  vi.spyOn(i18n, "showLanguage").mockRejectedValueOnce(new TypeError("Failed to fetch"));
  choose("Français");
  await until(() => expect(footer().textContent).toContain("Check your connection"));
  expect(location.pathname).toBe("/en");
  expect(localStorage.getItem("qp.web.language")).toBeNull();
  find("Try again", footer())!.click();
  await at("/fr");
});
