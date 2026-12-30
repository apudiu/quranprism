import type { Problem } from "./generated/model";

/** One field that the API refused, by its name in the body: "email", or "items[0].name". */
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
  /** On a 429 or a 503: in how many seconds asking again makes sense. */
  readonly retryAfter: number | undefined;

  constructor(status: number, problem: Partial<Problem>, retryAfter?: string | null) {
    super(problem.detail ?? `The API answered ${status}.`);
    this.name = "ApiError";
    this.status = status;
    // Something in front of the API, such as a proxy, answers without a code.
    this.code = problem.code ?? "unknown";
    // A form knows its fields by their names alone. "path.id" stays: no field has that.
    this.fields = (problem.errors ?? []).map(({ location, message }) => ({
      field: location.replace(/^body\./, ""),
      message,
    }));
    this.requestId = problem.request_id;
    this.retryAfter = secondsOf(retryAfter);
  }
}

/** The header holds seconds, or a date where a proxy wrote it. */
function secondsOf(header: string | null | undefined): number | undefined {
  if (!header) return undefined;
  if (/^\d+$/.test(header)) return Number(header);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}
