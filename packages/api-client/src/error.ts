import type { Problem } from "./generated/model";

/** One field that the API refused, by its name in the body: "email", or "items[0].name". "" if it names none. */
export interface FieldError {
  field: string;
  message: string;
}

/** In place of a code of the API: there was no answer in time, or one that cannot be read. */
export const NO_ANSWER = "no_answer";
export const UNREADABLE = "unreadable";

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** What the API answered when it was not a success. Compare `code`, never the words. */
export class ApiError extends Error {
  /** 0 when there was no answer: `code` is NO_ANSWER then. */
  readonly status: number;
  readonly code: string;
  readonly fields: readonly FieldError[];
  /** On a 5xx: finds the cause in the logs. */
  readonly requestId: string | undefined;
  /** On a 429 or a 503: in how many seconds asking again makes sense. */
  readonly retryAfter: number | undefined;

  /** `body` is whatever came: a proxy sends its own, and one of the API may lack a part. */
  constructor(status: number, body: unknown, retryAfter?: string | null, options?: ErrorOptions) {
    const problem = (typeof body === "object" && body !== null ? body : {}) as Partial<
      Record<keyof Problem, unknown>
    >;
    super(textOf(problem.detail) ?? `The API answered ${status}.`, options);
    this.name = "ApiError";
    this.status = status;
    // Something in front of the API, such as a proxy, answers without a code.
    this.code = textOf(problem.code) ?? "unknown";
    const errors: unknown[] = Array.isArray(problem.errors) ? problem.errors : [];
    this.fields = errors.flatMap((error) => {
      const { location, message } = (error ?? {}) as Record<string, unknown>;
      // Without words there is nothing to show. A form knows its fields by their names alone;
      // "path.id" stays: no field has that.
      if (typeof message !== "string") return [];
      return [{ field: (textOf(location) ?? "").replace(/^body\./, ""), message }];
    });
    this.requestId = textOf(problem.request_id);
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
