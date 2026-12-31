import { useApiQuery } from "@qp/app/api-query";
import { createEffect, createSignal } from "solid-js";

interface Question<T> {
  queryKey: readonly unknown[];
  queryFn: (context: { signal: AbortSignal }) => Promise<T>;
}

/**
 * Reads something for a press, before what the press does: the answer is always a new one, however
 * short ago the page read the same. One at a time; a second press takes the place of the first.
 */
export function useAskNow<A, T>(question: (asked: A) => Question<T>): (asked: A) => Promise<T> {
  const [now, setNow] = createSignal<{ turn: number; asked: Question<T> }>();
  let turn = 0;
  let last: unknown;
  let waiting: { resolve: (value: T) => void; reject: (error: unknown) => void } | undefined;
  const answer = useApiQuery<{ turn: number; value: T }>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const what = now();
    return {
      queryKey: [...(what?.asked.queryKey ?? []), "now", what?.turn],
      queryFn: async (context) => ({
        turn: what?.turn ?? 0,
        value: await what!.asked.queryFn(context),
      }),
      enabled: what !== undefined,
    };
  });
  createEffect(
    () => ({ data: answer.data, error: answer.error }),
    ({ data, error }) => {
      if (data?.turn === turn) waiting?.resolve(data.value);
      else if (error && error !== last) waiting?.reject(error);
      else return;
      last = error;
      waiting = undefined;
    },
  );
  return (asked) =>
    new Promise((resolve, reject) => {
      waiting = { resolve, reject };
      setNow({ turn: ++turn, asked: question(asked) });
    });
}
