import { afterEach, expect, it, vi } from "vitest";

import { isAccountPage, isEntry, isMailLink } from "~/lib/account-pages";
import { dropToken, keepToken, readToken, tokenIn } from "~/lib/mail-token";
import { comesBack, returnTo } from "~/lib/return-to";

afterEach(() => vi.unstubAllGlobals());

const to = (address: string) => returnTo(`?${new URLSearchParams({ to: address }).toString()}`);

it.each(["/verify-email", "/fr/verify-email", "/fa/reset-password", "/confirm-email-change"])(
  "%s is a link of a mail",
  (path) =>
    expect([isMailLink(path), isEntry(path), isAccountPage(path)]).toEqual([true, true, true]),
);

it("knows the other pages of an account, and no others", () => {
  expect(
    ["/en/sign-in", "/sign-up", "/bn/forgot-password", "/en/settings"].map(isAccountPage),
  ).toEqual([true, true, true, true]);
  expect(["/", "/en", "/en/surah/2", "/en/sign-in/x", "/verify-emails"].some(isAccountPage)).toBe(
    false,
  );
  expect(isMailLink("/en/sign-in")).toBe(false);
  // One is led back to the settings.
  expect(isEntry("/en/settings")).toBe(false);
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

it("finds the token of a link behind both signs, and keeps it for its own page only", () => {
  expect(tokenIn("?token=a-1_b", "")).toBe("a-1_b");
  expect(tokenIn("", "#token=a-1_b")).toBe("a-1_b");
  expect(tokenIn("?token=", "#x")).toBeUndefined();
  expect(readToken("/verify-email")).toBeUndefined();
  keepToken("/verify-email", "a-1_b");
  expect(readToken("/verify-email")).toBe("a-1_b");
  // A token for a new password is none for an address.
  expect(readToken("/reset-password")).toBeUndefined();
  expect({ ...localStorage }).toEqual({});
  dropToken();
  expect(readToken("/verify-email")).toBeUndefined();
  sessionStorage.setItem("qp.web.link", "{");
  expect(readToken("/verify-email")).toBeUndefined();
  sessionStorage.clear();
});
