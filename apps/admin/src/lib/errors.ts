import { ApiError, NO_ANSWER, UNREADABLE } from "@qp/api-client";

import { format, t, type MessageKey } from "~/lib/i18n";
import { NoAnswerError } from "~/lib/query";

/**
 * A save that nobody can say failed: no answer came, or one that does not tell. What was sent
 * may have been saved. `cause` is what went wrong.
 */
export class UnclearSaveError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "UnclearSaveError";
  }
}

/** A change that was never sent, because an earlier one was still being saved. */
export class NotSentError extends Error {
  constructor() {
    super("another change was still being saved");
    this.name = "NotSentError";
  }
}

/** The record is no longer the one that the person was asked about, or pressed the button for. */
export class ChangedError extends Error {
  constructor(
    /** They had agreed already, and it was not sent. */
    readonly isStopped: boolean,
  ) {
    super("the record has changed since it was shown");
    this.name = "ChangedError";
  }
}

/**
 * Whether the server may have done what a failed request asked for. So it may after a success
 * that cannot be read. Status 0 is a refresh without an answer: what was asked was refused before.
 */
export const isUnclear = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status >= 500 || (error.status > 0 && error.status < 400);

/**
 * What a code means on every screen. A screen that can say more passes its own words for it.
 */
const SHARED: Record<string, MessageKey> = {
  account_disabled: "errors.accountDisabled",
  email_not_verified: "errors.emailNotVerified",
  insufficient_permissions: "errors.forbidden",
  last_admin_protected: "errors.lastAdmin",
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
 * { group_name_taken: t("groups.nameTaken") }. A rule that no screen and no line above knows is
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

function wait(seconds: number | undefined): string {
  if (!seconds) return t("errors.waitAMoment");
  const n = seconds < 90 ? seconds : Math.ceil(seconds / 60);
  const count = format.number(n);
  return seconds < 90
    ? format.plural(n, {
        one: t("errors.waitSecond", { count }),
        other: t("errors.waitSeconds", { count }),
      })
    : t("errors.waitMinutes", { count });
}

/** Statuses that asking again, unchanged, cannot turn into a success. */
const FINAL = new Set([403, 404, 409, 410, 422]);

export const canRetry = (error: unknown): boolean =>
  !(error instanceof ApiError && FINAL.has(error.status));
