import { ApiError } from "@qp/api-client";

/** What stands after the "?" of an address can say what somebody searched for (PRV-16). */
const withoutSearch = (text: string, words: readonly string[]): string =>
  words.reduce(
    (left, word) => left.replaceAll(word, "…").replaceAll(encodeURIComponent(word), "…"),
    text.replace(/\?[^\s"')]*/g, "?…"),
  );

/** What went wrong, and what brought it about, the innermost last. */
function* causes(error: unknown): Generator {
  // One that names itself would go on for ever.
  for (let depth = 0; depth < 5 && error !== undefined; depth++) {
    yield error;
    error = error instanceof Error ? error.cause : undefined;
  }
}

function inWords(error: unknown, words: readonly string[]): string {
  if (!(error instanceof Error)) return withoutSearch(String(error), words);
  const api =
    error instanceof ApiError
      ? ` ${error.status} ${error.code}${error.requestId ? ` (request ${error.requestId})` : ""}`
      : "";
  return `${error.name}${api}: ${withoutSearch(error.message, words)}`;
}

/** The lines of the code, and nothing of what the error says. */
const placeOf = (error: unknown): string[] =>
  error instanceof Error
    ? (error.stack ?? "")
        .split("\n")
        .filter((line) => /^\s+at /.test(line))
        .slice(0, 6)
        .map((line) => line.trim())
    : [];

/**
 * One line for whoever runs the server, when a page could not be made: which kind of page, and why.
 * Never who asked, and never what they searched for (PRV-16).
 */
export function pageFailed(
  { route, status, search }: { route: string; status: number; search: URLSearchParams },
  error: unknown,
): string {
  const words = [...search.values()].filter(Boolean).sort((a, b) => b.length - a.length);
  return JSON.stringify({
    time: new Date().toISOString(),
    level: "ERROR",
    msg: "a page failed",
    route,
    status,
    cause: [...causes(error)].map((one) => inWords(one, words)),
    at: placeOf(error),
  });
}
