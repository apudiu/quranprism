import { takeAccessToken } from "@qp/api-client";

const NAME = "qp.web.refresh";
/** The word of a tab can come a little later than its place does. */
const HEARING_MS = 200;
/** A tab that the phone has put to sleep could keep its place for ever. The API takes a cookie twice for some seconds. */
const LONGEST_WAIT_MS = 3_000;

const after = (ms: number): Promise<undefined> =>
  new Promise((done) => void setTimeout(() => done(undefined), ms));

/**
 * One refresh for all tabs of this browser: they go one after the other, and who waited takes what the
 * one before has got. It goes from memory to memory, and is written down nowhere.
 */
export function shareRefresh(): (
  ask: () => Promise<string | undefined>,
) => Promise<string | undefined> {
  // A page over plain http, or a test.
  if (typeof BroadcastChannel !== "function" || !navigator.locks) return (ask) => ask();
  const tabs = new BroadcastChannel(NAME);
  let hear: ((token: string) => void) | undefined;
  tabs.addEventListener("message", ({ data }: MessageEvent<string>) => {
    takeAccessToken(data);
    hear?.(data);
  });
  return async (ask) => {
    let asking: Promise<string | undefined> | undefined;
    let isHeard = false;
    const askOnce = (): Promise<string | undefined> =>
      (asking ??= ask().then((token) => {
        if (token !== undefined) tabs.postMessage(token);
        return token;
      }));
    const heard = new Promise<string>((done) => {
      hear = (token) => {
        isHeard = true;
        done(token);
      };
    });
    const isFirst = await navigator.locks.request(NAME, { ifAvailable: true }, async (lock) => {
      if (lock) await askOnce();
      return lock !== null;
    });
    if (isFirst) return askOnce();
    /** Gives the token of the other tab when that comes in time. */
    const orAsk = async (ms: number): Promise<string | undefined> => {
      await Promise.race([heard, after(ms)]);
      return isHeard ? heard : askOnce();
    };
    return Promise.race([
      orAsk(LONGEST_WAIT_MS),
      navigator.locks.request(NAME, () => orAsk(HEARING_MS)),
    ]);
  };
}
