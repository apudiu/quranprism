import { listTextFindings } from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";

import { useAskNow } from "~/lib/ask-now";

import {
  anyOpen,
  findQuestion,
  nextOpen,
  type Among,
  type Asked,
  type Question,
} from "./questions";

const question = (version: string, asked: Asked) => ({
  queryKey: ["text-versions", version, "question", asked],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    findQuestion((part) => listTextFindings(version, part, { signal }), asked),
});

/** The question that an address means; null when there is none. */
export const useQuestion = (version: () => string, asked: () => Asked): ApiQuery<Question | null> =>
  useApiQuery<Question | null>(() => question(version(), asked()));

/** The same, asked for a press: somebody else may have answered since the page read it. */
export const useQuestionNow = () =>
  useAskNow(({ version, asked }: { version: string; asked: Asked }) => question(version, asked));

/** The place of the next one that is open; null when all of the group are answered. */
export const useNextOpen = () =>
  useAskNow(({ version, group, at }: { version: string; group: Among; at: number }) => ({
    queryKey: ["text-versions", version, "next open", group, at],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      nextOpen((part) => listTextFindings(version, part, { signal }), group, at),
  }));

/** The first one of the text that is open; null when all are answered. */
export const useAnyOpen = () =>
  useAskNow((version: string) => ({
    queryKey: ["text-versions", version, "any open"],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      anyOpen((part) => listTextFindings(version, part, { signal })),
  }));
