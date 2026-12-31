import { NoAnswerError } from "~/lib/query";

/**
 * What `ask` brings, or NoAnswerError after so long. The request ends then as well, and when
 * `left` does, so that nothing it brings later counts.
 */
export function inTime<T>(
  longest: number,
  ask: (signal: AbortSignal) => Promise<T>,
  left?: AbortSignal,
): Promise<T> {
  const end = new AbortController();
  const leave = (): void => end.abort(left?.reason);
  if (left?.aborted) leave();
  left?.addEventListener("abort", leave);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => {
      fail(new NoAnswerError());
      end.abort();
    }, longest);
  });
  return Promise.race([(async () => ask(end.signal))(), tooLong]).finally(() => {
    clearTimeout(timer);
    left?.removeEventListener("abort", leave);
  });
}
