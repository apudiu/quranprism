import { pageRoutes } from "virtual:file-routes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addressOf, isAccountPage, isEntry, straight } from "~/lib/addresses";
import { dropToken, guardToken, keepToken, readToken, tokenIn } from "~/lib/mail-token";
import { comesBack, returnTo } from "~/lib/return-to";

afterEach(() => vi.unstubAllGlobals());

const to = (address: string) => returnTo(`?${new URLSearchParams({ to: address }).toString()}`);

/** Every address of a page that is built, with something in the place of each ":name". */
const built = pageRoutes
  .map(({ path }) => path.replace(/^\/:lang\/?/, "/").replace(/:\w+/g, "2"))
  .filter((path) => !path.includes("*"));

it("has a word about every page that is built, so that none is kept on the way by mistake", () => {
  expect(built).toEqual(expect.arrayContaining(["/", "/search", "/settings", "/verify-email"]));
  expect(built.filter((path) => addressOf(path).kind === "unknown")).toEqual([]);
});

/** Ways to write "/en/verify-email", say: what the router takes for the same page, and more. */
const spellings = (path: string): string[] => [
  path,
  `/en${path}`,
  `/EN${path}`,
  `/zh${path}`,
  `/%65n${path}`,
  `/en${path}/`,
  `/en/${path}`,
  `/en${path.toUpperCase()}`,
  path.replace(/^\/./, (first) => first.toUpperCase()),
  `/en${path.replace("e", "%65")}`,
  `/en${path.replace("i", "%2569")}`,
];

it.each([
  ["/verify-email", "link"],
  ["/reset-password", "link"],
  ["/confirm-email-change", "link"],
  ["/sign-in", "entry"],
  ["/sign-up", "entry"],
  ["/forgot-password", "entry"],
  ["/settings", "account"],
  ["/search", "public"],
])("%s is of the kind %s, however it is written", (path, kind) => {
  for (const one of spellings(path)) {
    expect(addressOf(one), one).toMatchObject({ path, kind, isMangled: false });
    expect([isEntry(one), isAccountPage(one)], one).toEqual([
      ["link", "entry"].includes(kind),
      kind !== "public",
    ]);
    // And all of them lead to the one address.
    expect(straight(one) ?? one, one).toMatch(new RegExp(`^(/en|/zh-Hans)?${path}$`));
  }
});

it.each(["/en/nothing", "/en/sign-in/x", "/en/settings;x", "/verify-emails", "/constructor", "/%"])(
  "does not take %s for a page",
  (path) => expect(addressOf(path).kind).toBe("unknown"),
);

it.each([
  "/verify-email%3Ftoken=a-1_b",
  "/en/verify-email%253Ftoken%253Da-1_b",
  "/verify-email;token=a-1_b",
  "/en/Verify-Email&token=a-1_b",
  "/verify-email&amp;token=a-1_b",
  "/verify-email%20",
])("knows the page of a link behind what a mail program made of it: %s", (path) => {
  expect(addressOf(path)).toMatchObject({ path: "/verify-email", kind: "link", isMangled: true });
});

it.each([
  "https://evil.example",
  "https://evil.example/en/search",
  "//evil.example",
  "//evil.example/en/search",
  "/\\evil.example",
  "/\\/evil.example/en/search",
  "/\t/evil.example",
  "/en/..//evil.example",
  "/en/../..//evil.example/en/search",
  "javascript:alert(1)",
  "en/search",
  "",
  "/",
  // No page of ours.
  "/en/nothing",
  "/api/v1/me",
  // Would only lead back here.
  "/en/sign-in?to=/en/search",
  "/en/sign-up",
  "/fr/verify-email?token=x",
  "/en/reset-password",
])("does not lead back to %j", (address) => expect(to(address)).toBeUndefined());

it("leads back to a page of ours, whatever it was looking for", () => {
  expect(to("/en/search?q=2:255#x")).toBe("/en/search?q=2:255#x");
  // The language was changed on the way.
  expect(to("/fr/search")).toBe("/en/search");
  expect(returnTo("")).toBeUndefined();
});

it("asks to come back to where somebody is, and passes that on between the ways in", () => {
  const at = (pathname: string, search = "", hash = "") => ({ pathname, search, hash });
  expect(comesBack("/sign-in", at("/en"))).toBe("/en/sign-in");
  expect(comesBack("/sign-in", at("/en/search", "?q=a&b", "#c"))).toBe(
    "/en/sign-in?to=%2Fen%2Fsearch%3Fq%3Da%26b%23c",
  );
  expect(comesBack("/sign-up", at("/en/sign-in", "?to=%2Fen%2Fsearch"))).toBe(
    "/en/sign-up?to=%2Fen%2Fsearch",
  );
  expect(comesBack("/sign-up", at("/en/sign-in", "?to=https://evil.example"))).toBe("/en/sign-up");
  expect(comesBack("/sign-in", at("/en/verify-email"))).toBe("/en/sign-in");
});

const parts = (address: string) => new URL(address, "https://web.example");

it.each([
  "/verify-email?token=a-1_b",
  "/verify-email#token=a-1_b",
  "/verify-email?x=1&token=a-1_b&y=2",
  // What mail programs make of it.
  "/verify-email?x=1&amp;token=a-1_b",
  "/verify-email?token=a-1_b%20",
  "/verify-email?token=%20%0Aa-1_b+",
  "/verify-email?token%3Da-1_b",
  "/verify-email%3Ftoken=a-1_b",
  "/verify-email%253Ftoken%253Da-1_b",
  "/verify-email;token=a-1_b",
  "/verify-email&token=a-1_b",
  "/verify-email?Token=a-1_b.",
  "/verify-email?token=old#token=a-1_b",
])("finds the token in %s", (address) => expect(tokenIn(parts(address))).toBe("a-1_b"));

it.each(["/verify-email", "/verify-email?token=", "/verify-email?token=%20#x", "/x?mytoken=a"])(
  "finds none in %s",
  (address) => expect(tokenIn(parts(address))).toBeUndefined(),
);

describe("a token belongs to one opening of its link", () => {
  const leadTo = vi.fn();
  /** Loads a page, as the browser says it was. */
  const load = (address: string, type = "navigate"): void => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type } as never]);
    history.replaceState(null, "", address);
    guardToken(leadTo);
  };
  /** The link, up to where the app has read it. */
  const open = (): void => {
    keepToken("/verify-email", "a-1_b");
    load("/en/verify-email");
    expect(readToken("/verify-email")).toBe("a-1_b");
  };
  beforeEach(() => {
    leadTo.mockReset();
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("is there for its own page, in this tab alone", () => {
    open();
    expect({ ...localStorage }).toEqual({});
    // A token for a new password is none for an address.
    expect(readToken("/reset-password")).toBeUndefined();
  });
  it("is still there when the page is loaded again", () => {
    open();
    load("/fr/verify-email", "reload");
    expect(readToken("/verify-email")).toBe("a-1_b");
  });
  it("waits while the page cannot be had, and the app has not read it yet", () => {
    keepToken("/verify-email", "a-1_b");
    load("/en/verify-email");
    load("/en/verify-email");
    expect(readToken("/verify-email")).toBe("a-1_b");
  });
  it.each([
    ["Back", "/en/verify-email", "back_forward"],
    ["the same address without a token", "/en/verify-email", "navigate"],
    ["another page", "/en", "navigate"],
    ["another kind of link", "/en/reset-password", "navigate"],
    ["another page loaded again", "/en/search", "reload"],
  ])("is gone after %s", (_, address, type) => {
    open();
    load(address, type);
    expect(sessionStorage.getItem("qp.web.link")).toBeNull();
  });
  it("is gone when the browser brings a page back as it was left", () => {
    open();
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
    expect(readToken("/verify-email")).toBe("a-1_b");
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(readToken("/verify-email")).toBeUndefined();
  });
  it("is gone when it was used, and nothing breaks over what cannot be read", () => {
    open();
    dropToken();
    expect(readToken("/verify-email")).toBeUndefined();
    sessionStorage.setItem("qp.web.link", "{");
    expect(readToken("/verify-email")).toBeUndefined();
    load("/en");
  });
  it("comes out of an address with a language too, by a new load of the page", () => {
    load("/fr/verify-email#token=a-1_b");
    expect(leadTo).toHaveBeenCalledWith("/fr/verify-email");
    expect(readToken("/verify-email")).toBe("a-1_b");
    load("/fr/search#token=x");
    expect(leadTo).toHaveBeenCalledTimes(1);
  });
});
