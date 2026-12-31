import { ApiError, NO_ANSWER, UNREADABLE } from "./error";
import type { RefreshResponse } from "./generated/model";

interface Settings {
  /** Where the API is. Empty: the address of the page, where a proxy hands /v1 on. */
  baseUrl: string;
  /** How it asks. A server gives its own, with what belongs to each request; otherwise that of the browser. */
  fetch: ((input: string, init: RequestInit) => Promise<Response>) | undefined;
  /** Called when a session that existed is over: its refresh was refused. */
  onSignedOut: () => void;
  /**
   * How a browser with several tabs asks for a new token once and not once in each: gives what `ask`
   * brings, or what another tab has just got. By itself every tab asks.
   */
  share: (ask: () => Promise<string | undefined>) => Promise<string | undefined>;
}

const REFRESH = "/v1/auth/refresh";
/** These answer 401 for reasons of their own, such as a wrong password. */
const WITHOUT_SESSION = [REFRESH, "/v1/auth/login", "/v1/auth/logout"];

/** Longer than a slow phone needs, and shorter than a person waits: all requests wait for a refresh. */
const LONGEST_REFRESH_MS = 10_000;

const settings: Settings = {
  baseUrl: "",
  fetch: undefined,
  onSignedOut: () => undefined,
  share: (ask) => ask(),
};
/**
 * In memory only: what a script can read from storage, a script that does not belong here can
 * read as well. After a reload the refresh cookie, which no script sees, brings a new one.
 */
let accessToken: string | undefined;
interface Refresh {
  answer: Promise<boolean>;
  end: AbortController;
}
/** The one that is on its way. */
let refreshing: Refresh | undefined;

export function configure(changes: Partial<Settings>): void {
  Object.assign(settings, changes);
}

/** After a sign-in the token of its answer; undefined after a sign-out. */
export function setAccessToken(token: string | undefined): void {
  // Whoever waits for the refresh of the session before goes on without it. Its request ends as well,
  // or a late answer could put the cookie of that session in the place of the new one.
  refreshing?.end.abort();
  refreshing = undefined;
  accessToken = token;
}

/** Another tab has a newer token of the same person, and this one need not ask for its own. */
export function takeAccessToken(token: string): void {
  if (accessToken !== undefined && isSamePerson(accessToken, token)) accessToken = token;
}

/** Read anew: it changes while something is awaited, which TypeScript does not follow. */
const tokenNow = (): string | undefined => accessToken;

function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken !== undefined) headers.set("Authorization", `Bearer ${accessToken}`);
  // Not kept from the start: a test puts another one in its place.
  const ask = settings.fetch ?? fetch;
  return ask(settings.baseUrl + path, { ...init, headers, credentials: "include" });
}

/** Whose token it is. Only the API can check a token; here it is enough to compare two. */
function personOf(token: string): string | undefined {
  try {
    const payload = token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/");
    const { sub } = JSON.parse(atob(payload)) as { sub?: unknown };
    return typeof sub === "string" && sub !== "" ? sub : undefined;
  } catch {
    return undefined;
  }
}

/** A token that cannot be read belongs to nobody we know, so it is not the same person. */
function isSamePerson(one: string, other: string): boolean {
  const person = personOf(one);
  return person !== undefined && person === personOf(other);
}

function endSession(): void {
  const hadSession = accessToken !== undefined;
  accessToken = undefined;
  if (hadSession) settings.onSignedOut();
}

/** What `work` brings, or the reason of the signal as soon as that ends it. The work itself goes on. */
function orEnd<T>(work: Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    // The reason is what the caller gave to abort(), and that need not be an Error.
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors
    const stop = (): void => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    if (signal.aborted) stop();
  });
}

/** The new token, or undefined when the API refuses one. */
async function askForToken(signal: AbortSignal): Promise<string | undefined> {
  const response = await send(REFRESH, { method: "POST", signal });
  // Only a refusal ends the session. A server that is down, or asks to wait, does not.
  if (response.status === 401) return undefined;
  if (!response.ok) throw await failure(response);
  const { access_token: token } = ((await bodyOf(response)) ?? {}) as Partial<RefreshResponse>;
  if (typeof token !== "string") throw unreadable(response);
  return token;
}

async function refresh(end: AbortController): Promise<boolean> {
  const before = accessToken;
  const timer = setTimeout(() => end.abort(), LONGEST_REFRESH_MS);
  let renewed: string | undefined;
  try {
    renewed = await orEnd(
      settings.share(() => askForToken(end.signal)),
      end.signal,
    );
  } catch (cause) {
    // Somebody signed in or out here meanwhile: that counts, not this answer.
    if (refreshing?.end !== end) return tokenNow() !== undefined;
    if (cause instanceof ApiError) throw cause;
    throw new ApiError(0, { code: NO_ANSWER, detail: "The API did not answer." }, null, { cause });
  } finally {
    clearTimeout(timer);
  }
  if (refreshing?.end !== end) return tokenNow() !== undefined;
  // The web app and the admin app share the cookie. After a sign-in in the other one it may be
  // that of somebody else, and nothing that this person began may go on in their name.
  if (renewed !== undefined && (before === undefined || isSamePerson(before, renewed))) {
    accessToken = renewed;
    return true;
  }
  endSession();
  return false;
}

/**
 * Asks for a new access token with the refresh cookie: at the start of an app, and by itself when
 * one ran out. Whoever asks meanwhile waits for the same answer, because a cookie works once.
 *
 * false means that nobody is signed in. When there is no answer, nobody knows: it throws an
 * ApiError with the code NO_ANSWER then, after 10 seconds at the latest, and the session stays.
 */
export function restoreSession(): Promise<boolean> {
  if (refreshing) return refreshing.answer;
  const end = new AbortController();
  const mine: Refresh = { end, answer: Promise.resolve(false) };
  // In its place first: refresh() looks there whether it still counts.
  refreshing = mine;
  mine.answer = refresh(end).finally(() => {
    if (refreshing === mine) refreshing = undefined;
  });
  return mine.answer;
}

/** undefined for a 204, and for a 202 without a body. */
async function bodyOf(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return text === "" ? undefined : JSON.parse(text);
  } catch (cause) {
    throw unreadable(response, cause);
  }
}

/** A success that is not from the API, such as the page of a network that wants a sign-in first. */
const unreadable = (response: Response, cause?: unknown): ApiError =>
  new ApiError(response.status, { code: UNREADABLE, detail: "The answer cannot be read." }, null, {
    cause,
  });

async function failure(response: Response): Promise<ApiError> {
  // Not everything that answers is the API: a proxy sends a page of its own.
  const body: unknown = await response.json().catch(() => undefined);
  return new ApiError(response.status, body, response.headers.get("Retry-After"));
}

/** What every generated function calls. Answers with the body, throws an ApiError otherwise. */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The generated address may carry a query after the path.
  const [route = path] = path.split("?");
  const tokenSent = accessToken;
  let response = await send(path, init);
  if (response.status === 401 && tokenSent !== undefined && !WITHOUT_SESSION.includes(route)) {
    // Another request may have brought a new token while this one was on its way. With no token the
    // session is over: asking for one now would go on as whoever has the cookie. A caller who leaves
    // ends the own wait alone: the others need that answer too.
    if (accessToken === tokenSent) await orEnd(restoreSession(), init.signal);
    const now = tokenNow();
    if (now !== undefined && now !== tokenSent && isSamePerson(tokenSent, now)) {
      response = await send(path, init);
    }
  }
  if (!response.ok) throw await failure(response);
  return (await bodyOf(response)) as T;
}
