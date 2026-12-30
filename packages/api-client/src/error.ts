import type { Problem } from "./generated/model";

/** One field that the API refused, by its name in the request. */
export interface FieldError {
  field: string;
  message: string;
}

/** What the API answered when it was not a success. Compare `code`, never the words. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: readonly FieldError[];
  /** On a 5xx: finds the cause in the logs. */
  readonly requestId: string | undefined;

  constructor(status: number, problem: Partial<Problem>) {
    super(problem.detail ?? `The API answered ${status}.`);
    this.name = "ApiError";
    this.status = status;
    // Something in front of the API, such as a proxy, answers without a code.
    this.code = problem.code ?? "unknown";
    this.fields = (problem.errors ?? []).map(({ field, message }) => ({ field, message }));
    this.requestId = problem.request_id;
  }
}
