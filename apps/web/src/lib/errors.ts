import { ApiError, NO_ANSWER, UNREADABLE } from "@qp/api-client";
import { NoAnswerError } from "@qp/app/query";
import { ChangedError, NotSentError, UnclearSaveError } from "@qp/app/save-errors";

import { t, type MessageKey } from "~/lib/i18n/t";

/**
 * What a code means on every screen. A screen that can say more passes its own words for it.
 */
const SHARED: Record<string, MessageKey> = {
  account_disabled: "errors.accountDisabled",
  email_not_verified: "errors.emailNotVerified",
  insufficient_permissions: "errors.forbidden",
  // These two are the client's own.
  [NO_ANSWER]: "errors.noAnswer",
  [UNREADABLE]: "errors.unreadable",
};

/** Says no more than the status. */
const GENERIC = new Set([
  "bad_request",
  "body_too_large",
  "conflict",
  "forbidden",
  "not_acceptable",
  "not_found",
  "method_not_allowed",
  "request_cancelled",
  "unauthorized",
  "unknown",
  "unsupported_media_type",
  "validation_failed",
]);

/**
 * Why something failed, in words for the person it failed for.
 *
 * `codes` lets a screen explain the rules it knows, by the API's stable code:
 * { email_taken: t("signUp.emailTaken") }. A rule that no screen and no line above knows is
 * told in the API's words; everything else follows from the status.
 */
export function errorText(error: unknown, codes: Record<string, string> = {}): string {
  if (error instanceof NotSentError) return t("errors.notSent");
  if (error instanceof ChangedError) {
    return error.isStopped ? t("errors.changedNotSent") : t("errors.changedMeanwhile");
  }
  if (error instanceof UnclearSaveError) {
    return `${errorText(error.cause, codes)} ${t("errors.maybeSaved")}`;
  }
  if (error instanceof NoAnswerError) return t("errors.noAnswer");
  // Not an answer at all: fetch() rejects when the network does.
  if (!(error instanceof ApiError)) return t("errors.network");

  if (Object.hasOwn(codes, error.code)) return codes[error.code]!;
  const shared = Object.hasOwn(SHARED, error.code) ? SHARED[error.code] : undefined;
  if (shared) return t(shared);
  // How long to wait says more than the API's words for a 429.
  if (error.status < 500 && error.status !== 429 && !GENERIC.has(error.code) && error.message) {
    return sentence(error.message);
  }

  switch (error.status) {
    case 401:
      return t("errors.signedOut");
    case 403:
      return t("errors.forbidden");
    case 404:
    case 410:
      return t("errors.notFound");
    case 409:
      return t("errors.conflict");
    case 422:
      return t("errors.invalid");
    case 429:
      return `${t("errors.tooMany")} ${wait(error.retryAfter)}`;
    case 503:
      return `${t("errors.unavailable")} ${wait(error.retryAfter)}`;
    default:
      return error.requestId
        ? t("errors.unexpectedReference", { reference: error.requestId })
        : t("errors.unexpected");
  }
}

/** The API writes "group name already taken". */
function sentence(text: string): string {
  const start = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(start) ? start : `${start}.`;
}

/** "Try again in 14 minutes." */
export function wait(seconds: number | undefined): string {
  if (!seconds) return t("errors.waitAMoment");
  return seconds < 90
    ? t.plural("errors.waitSeconds", seconds)
    : t.plural("errors.waitMinutes", Math.ceil(seconds / 60));
}

/** Statuses that asking again, unchanged, cannot turn into a success. */
const FINAL = new Set([403, 404, 409, 410, 422]);

export const canRetry = (error: unknown): boolean =>
  !(error instanceof ApiError && FINAL.has(error.status));
