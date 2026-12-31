import { ApiError } from "@qp/api-client";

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
