import { ApiError } from "./error";
import type { Problem, RefreshResponse } from "./generated/model";

interface Settings {
  /** Where the API is. Empty: the address of the page, where a proxy hands /v1 on. */
  baseUrl: string;
  /** Called when a session that existed is over: its refresh was refused. */
  onSignedOut: () => void;
}

const REFRESH = "/v1/auth/refresh";
/** These answer 401 for reasons of their own, such as a wrong password. */
const WITHOUT_SESSION = [REFRESH, "/v1/auth/login", "/v1/auth/logout"];

const settings: Settings = { baseUrl: "", onSignedOut: () => undefined };
/**
 * In memory only: what a script can read from storage, a script that does not belong here can
 * read as well. After a reload the refresh cookie, which no script sees, brings a new one.
 */
let accessToken: string | undefined;
let refreshing: Promise<boolean> | undefined;

export function configure(changes: Partial<Settings>): void {
  Object.assign(settings, changes);
}

/** After a sign-in the token of its answer; undefined after a sign-out. */
export function setAccessToken(token: string | undefined): void {
  accessToken = token;
}

/** Read anew: it changes while something is awaited, which TypeScript does not follow. */
const tokenNow = (): string | undefined => accessToken;

function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken !== undefined) headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(settings.baseUrl + path, { ...init, headers, credentials: "include" });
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

async function refresh(): Promise<boolean> {
  const before = accessToken;
  const response = await send(REFRESH, { method: "POST" });
  const renewed = response.ok ? ((await response.json()) as RefreshResponse).access_token : "";
  // Only a refusal ends the session. A server that is down does not.
  if (!response.ok && response.status !== 401) throw await failure(response);
  // Somebody signed in or out here while this was on its way: that counts, not this answer.
  if (tokenNow() !== before) return tokenNow() !== undefined;
  // The web app and the admin app share the cookie. After a sign-in in the other one it may be
  // that of somebody else, and nothing that this person began may go on in their name.
  if (response.ok && (before === undefined || isSamePerson(before, renewed))) {
    accessToken = renewed;
    return true;
  }
  endSession();
  return false;
}

/**
 * Asks for a new access token with the refresh cookie: at the start of an app, and by itself when
 * one ran out. Whoever asks meanwhile waits for the same answer, because a cookie works once.
 */
export function restoreSession(): Promise<boolean> {
  refreshing ??= refresh().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

async function failure(response: Response): Promise<ApiError> {
  // Not everything that answers is the API: a proxy sends a page of its own.
  const problem = (await response.json().catch(() => ({}))) as Partial<Problem>;
  return new ApiError(response.status, problem, response.headers.get("Retry-After"));
}

/** What every generated function calls. Answers with the body, throws an ApiError otherwise. */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The generated address may carry a query after the path.
  const [route = path] = path.split("?");
  const tokenSent = accessToken;
  let response = await send(path, init);
  if (response.status === 401 && tokenSent !== undefined && !WITHOUT_SESSION.includes(route)) {
    // Another request may have brought a new token while this one was on its way. With no token the
    // session is over: asking for one now would go on as whoever has the cookie.
    if (accessToken === tokenSent) await restoreSession();
    const now = tokenNow();
    if (now !== undefined && now !== tokenSent && isSamePerson(tokenSent, now)) {
      response = await send(path, init);
    }
  }
  if (!response.ok) throw await failure(response);
  // 204, and 202 without a body.
  const text = await response.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
}
