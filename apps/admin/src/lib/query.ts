import { ApiError } from "@qp/api-client";
import { QueryClient } from "@tanstack/solid-query";

/** Asking again helps when the server or the way to it had a problem, not when it said no. */
const mayHelp = (error: Error): boolean => !(error instanceof ApiError) || error.status >= 500;

/** One for each request on the server, or one visitor gets the answers of another. */
export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: (failures, error) => failures < 2 && mayHelp(error) },
    },
  });
