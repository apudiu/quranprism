import { ApiError } from "@qp/api-client";
import { expect, test } from "vitest";

import { createQueryClient } from "~/lib/query";

test.each([
  ["a refusal", new ApiError(404, {}), 1],
  ["a server that failed", new ApiError(503, {}), 3],
  ["no answer at all", new TypeError("network"), 3],
])("%s is asked for %#", async (_, error, times) => {
  let asked = 0;
  const query = createQueryClient().fetchQuery({
    queryKey: ["x"],
    retry: createQueryClient().getDefaultOptions().queries?.retry,
    retryDelay: 0,
    queryFn: () => {
      asked++;
      return Promise.reject(error);
    },
  });
  await expect(query).rejects.toBe(error);
  expect(asked).toBe(times);
});
