import { ApiError } from "@qp/api-client";
import { QueryCache, QueryClient } from "@tanstack/solid-query";

/** A read that got no answer in time. Asking again would only double the wait. */
export class NoAnswerError extends Error {
  constructor() {
    super("no answer in time");
    this.name = "NoAnswerError";
  }
}

/** A wait longer than this is for the person to decide about, not for a spinner. */
const LONGEST_WAIT_SECONDS = 3;

/** A refusal says that what they may do has changed since the page asked: the menu follows. */
export function noticeRefusal(cache: QueryClient, error: unknown): void {
  if (error instanceof ApiError && error.code === "insufficient_permissions") {
    void cache.invalidateQueries({ queryKey: ["me"], exact: true });
  }
}

/** One for each document. */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, { queryKey }) => {
        // Not when that question itself is refused: it would ask for ever.
        if (queryKey[0] !== "me") noticeRefusal(client, error);
      },
    }),
    defaultOptions: {
      queries: {
        // Asking again helps when the server or the way to it had a problem, not when it said
        // no. One that says how long to wait is not asked sooner.
        retry: (failures, error) => {
          if (error instanceof NoAnswerError) return false;
          if (error instanceof ApiError) {
            if (error.status < 500) return false;
            if ((error.retryAfter ?? 0) > LONGEST_WAIT_SECONDS) return false;
          }
          return failures < 2;
        },
        retryDelay: (failures, error) =>
          1000 * Math.max(2 ** failures, (error instanceof ApiError && error.retryAfter) || 0),
        staleTime: 30_000,
        // Back is there at once: old, and read again behind it.
        gcTime: 30 * 60_000,
        // Offline, a query would otherwise wait without saying so. Trying is what turns it
        // into an error that a person can see.
        networkMode: "always",
        refetchOnReconnect: true,
      },
    },
  });
  return client;
}
