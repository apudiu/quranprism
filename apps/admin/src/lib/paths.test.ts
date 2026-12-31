import { describe, expect, it, vi } from "vitest";

import { forgotPassword, isPublicPath, loginPath, safeRedirect, webApp } from "./paths";

describe("safeRedirect", () => {
  it.each([
    ["/groups", "/groups"],
    ["/groups?tab=2#top", "/groups?tab=2#top"],
    ["/users/../groups", "/groups"],
    ["/loginhistory", "/loginhistory"],
    ["/search?q=//x", "/search?q=//x"],
  ])("keeps %s", (raw, want) => {
    expect(safeRedirect(raw)).toBe(want);
  });

  it.each([
    [null],
    [""],
    ["groups"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["/\t/evil.example"],
    ["/.//evil.example"],
    ["/x/..//evil.example"],
    ["https://evil.example/groups"],
    ["http://app.invalid.evil.example/"],
    ["javascript:alert(1)"],
    ["//["],
    ["/login"],
    ["/Login/?redirect=/groups"],
    ["/design/buttons"],
  ])("sends %j home", (raw) => {
    expect(safeRedirect(raw)).toBe("/");
  });

  it("undoes loginPath", () => {
    const url = new URL(loginPath("/groups?a=1&b=2"), "http://x");
    expect(safeRedirect(url.searchParams.get("redirect"))).toBe("/groups?a=1&b=2");
  });
});

it("knows the web app only when that is another place (ADM-15)", () => {
  expect([webApp(), forgotPassword()]).toEqual([
    "https://quranprism.test/",
    "https://quranprism.test/forgot-password",
  ]);
  for (const address of ["", "/", location.origin, `${location.origin}/listen`]) {
    vi.stubEnv("VITE_WEB_URL", address);
    expect([webApp(), forgotPassword()], address).toEqual([undefined, undefined]);
  }
  vi.unstubAllEnvs();
});

it("treats the sign-in page as public however the router would match it", () => {
  expect(["/login", "/login/", "/LOGIN"].map(isPublicPath)).toEqual([true, true, true]);
  expect(["/", "/logins", "/login/x"].map(isPublicPath)).toEqual([false, false, false]);
});

it("opens the pages of the shared parts without a session, in development", () => {
  expect(["/design", "/design/", "/design/buttons"].map(isPublicPath)).toEqual([true, true, true]);
  expect(["/designs", "/groups/design"].filter(isPublicPath)).toEqual([]);
  vi.stubEnv("DEV", false);
  expect(isPublicPath("/design")).toBe(false);
  vi.unstubAllEnvs();
});
