import { ApiError, NO_ANSWER, UNREADABLE } from "@qp/api-client";
import { NotSentError, UnclearSaveError, isUnclear } from "@qp/app/save-errors";
import { beforeAll, expect, it } from "vitest";

import { canRetry, errorText } from "~/lib/errors";
import { loadTexts } from "~/lib/i18n";

// In the app the way to a page waits for them.
beforeAll(() => loadTexts());

const err = (status: number, problem = {}, retryAfter?: string) =>
  new ApiError(status, problem, retryAfter);

it.each([
  [401, "session", true],
  [403, "permission", false],
  [404, "does not exist", false],
  [409, "conflicts", false],
  [410, "was removed", false],
  [422, "not accepted", false],
  [429, "Too many attempts", true],
  [503, "busy", true],
  [500, "on our side", true],
])("explains a %i", (status, text, retry) => {
  expect(errorText(err(status))).toContain(text);
  expect(canRetry(err(status))).toBe(retry);
});

it("says how long to wait", () => {
  const wait = (s: string) => errorText(err(429, {}, s));
  expect(wait("1")).toContain("in 1 second.");
  expect(wait("30")).toContain("in 30 seconds.");
  expect(wait("600")).toContain("in 10 minutes.");
  expect(errorText(err(503))).toContain("in a moment");
});

it("gives the reference of an unexpected failure", () => {
  expect(errorText(err(500, { request_id: "req-7" }))).toContain("Reference: req-7.");
});

it("prefers what a screen knows about a domain code", () => {
  const codes = { group_in_use: "People are still in it." };
  expect(errorText(err(409, { code: "group_in_use" }), codes)).toBe("People are still in it.");
  expect(errorText(err(409, { code: "toString", detail: "of the API" }), codes)).toBe(
    "Of the API.",
  );
});

it("tells a dead network from an answer", () => {
  expect(errorText(new TypeError("Failed to fetch"))).toContain("could not be reached");
  expect(canRetry(new TypeError("Failed to fetch"))).toBe(true);
});

it("says that a save without an answer may have worked", () => {
  const text = errorText(new UnclearSaveError(new TypeError("Failed to fetch")));
  expect(text).toContain("could not be reached");
  expect(text).toContain("may have been saved");
  expect(errorText(new UnclearSaveError(err(500, { request_id: "req-7" })))).toContain("req-7");
});

it("says that a dropped change was not saved", () => {
  expect(errorText(new NotSentError())).toContain("was not saved");
});

it.each([
  ["insufficient_permissions", 403, "do not have permission"],
  ["account_disabled", 403, "disabled"],
  ["email_not_verified", 403, "Confirm your email address"],
])("has the same words for %s on every screen", (code, status, text) => {
  const error = err(status, { code, detail: "of the API" });
  expect(errorText(error)).toContain(text);
  expect(errorText(error, { [code]: "The screen's own." })).toBe("The screen's own.");
});

it("tells a rule nobody has words for in the API's", () => {
  const detail = "the voice is published";
  expect(errorText(err(409, { code: "voice_published", detail }))).toBe("The voice is published.");
  // The code of the status alone: the API's words are for programs then.
  expect(errorText(err(422, { code: "validation_failed", detail }))).toContain("not accepted");
  // How long to wait says more than a rule.
  expect(errorText(err(429, { code: "account_locked", detail }, "30"))).toContain("30 seconds");
});

it("knows when a save may have worked", () => {
  expect(isUnclear(err(503))).toBe(true);
  expect(isUnclear(new TypeError("Failed to fetch"))).toBe(true);
  expect(isUnclear(err(409))).toBe(false);
  // A success that nobody can read, and a refresh that got no answer after a refusal.
  expect(isUnclear(err(200, { code: UNREADABLE }))).toBe(true);
  expect(isUnclear(err(0, { code: NO_ANSWER }))).toBe(false);
});

it("has words for what the client itself finds", () => {
  const detail = "of the client";
  expect(errorText(err(0, { code: NO_ANSWER, detail }))).toContain("did not answer in time");
  expect(errorText(err(200, { code: UNREADABLE, detail }))).toContain("could not be read");
  expect(canRetry(err(0, { code: NO_ANSWER }))).toBe(true);
});
