// A stand-in for the API and for what a test's browser lacks. For the tests of all apps.
import { expect, vi } from "vitest";

/**
 * Not the second it waits by itself: the first of a run imports what it needs, which takes
 * longer than that on a busy machine.
 */
export const until = <T>(check: () => T | Promise<T>): Promise<T> =>
  vi.waitFor(check, { timeout: 10_000 });

export const showsIn = (root: HTMLElement, text: string): Promise<void> =>
  until(() => expect(root.textContent).toContain(text));

type Answer = (req: Request) => Response | Promise<Response>;

/** A page of a list, as the API answers one. */
export const listOf = (items: unknown[] | null, total = items?.length ?? 0, offset = 0): Response =>
  Response.json({ items, total, offset, limit: 50 });

/** What an app adds to it. */
export interface Ways {
  /** What somebody may do of whom a test says nothing. */
  permissions?: string[];
  /** Files beside the API, by their address. */
  file?: (path: string) => string | undefined;
  /** Where an app writes on the device that somebody signed in there. */
  mark?: string;
}

/** The id and the start of the address of somebody are their name, and their token holds it. */
export class FakeAPI {
  /** Whom the refresh cookie of this browser belongs to. */
  cookie: string | undefined;
  /** By name; English when nothing is said. */
  languages: Record<string, string> = {};
  /** By name; those of the app (Ways) when nothing is said. */
  permissions: Record<string, string[]> = {};
  revoked = new Set<string>();
  /** Who has not opened the link in the email yet. */
  unconfirmed = new Set<string>();
  /** How many access tokens there were, and the first of them that is still good. */
  #tokens = 0;
  #firstGood = 1;
  #ways: Ways;
  /** Every request, as "GET /v1/me". */
  asked: string[] = [];
  /** Everything but signing in and out is answered from here; that too where it is named. */
  routes: Record<string, Answer> = {
    "GET /v1/me": (req) => Response.json(this.person(this.who(req))),
  };

  constructor(ways: Ways = {}) {
    this.#ways = ways;
  }

  get mark(): string | undefined {
    return this.#ways.mark;
  }

  person = (name: string) => ({
    id: name,
    email: `${name}@example.com`,
    name: name.charAt(0).toUpperCase() + name.slice(1),
    groups: [],
    created_at: "2026-01-02T03:04:05Z",
    email_verified_at: this.unconfirmed.has(name) ? undefined : "2026-01-02T03:05:06Z",
    ui_language: this.languages[name] ?? "en",
    permissions: this.permissions[name] ?? this.#ways.permissions ?? [],
  });
  /** The time of the access tokens is over, as it is every few minutes. */
  expire(): void {
    this.#firstGood = this.#tokens + 1;
  }
  who = (req: Request): string => {
    const [, payload] = (req.headers.get("authorization") ?? "").split(".");
    if (!payload) return "";
    const { sub, nth } = JSON.parse(atob(payload)) as { sub: string; nth: number };
    return nth < this.#firstGood ? "" : sub;
  };
  times = (route: string): number => this.asked.filter((r) => r === route).length;
  fail(route: string, status: number, body: object = {}, headers?: Record<string, string>): void {
    this.routes[route] = () => Response.json(body, { status, headers });
  }

  fetch = async (input: Request | string, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const route = `${req.method} ${new URL(req.url).pathname}`;
    this.asked.push(route);
    const file = this.#ways.file?.(new URL(req.url).pathname);
    if (file !== undefined) return new Response(file);
    const answer = this.routes[route];
    if (answer && route.includes("/v1/auth/")) return answer(req);
    const session = (name: string): Response => {
      // The client reads whose it is, to refuse to go on as somebody else.
      const payload = btoa(JSON.stringify({ sub: name, nth: ++this.#tokens }));
      const access_token = `h.${payload}.s`;
      return Response.json({ access_token, user: this.person(name), access_expires_at: "" });
    };
    if (route === "POST /v1/auth/login") {
      const { email } = (await req.json()) as { email: string };
      this.cookie = email.split("@")[0]!;
      return session(this.cookie);
    }
    if (route === "POST /v1/auth/logout") {
      this.cookie = undefined;
      return new Response(null, { status: 204 });
    }
    if (route === "POST /v1/auth/refresh") {
      const isGood = this.cookie !== undefined && !this.revoked.has(this.cookie);
      return isGood ? session(this.cookie!) : Response.json({}, { status: 401 });
    }
    if (!this.who(req) || this.revoked.has(this.who(req))) {
      return Response.json({}, { status: 401 });
    }
    return answer ? answer(req) : Response.json({}, { status: 404 });
  };
}

/** What the app takes the screen for. A test starts on a desktop. */
export function onScreen(kind: "phone" | "desktop"): void {
  vi.stubGlobal("matchMedia", (media: string) =>
    Object.assign(new EventTarget(), {
      media,
      matches: media.includes("<") === (kind === "phone"),
    }),
  );
}

let api: FakeAPI;

/** Call in beforeEach. Outside a browser a Request cannot be made from a path alone. */
export function fakeBrowser(ways?: Ways): FakeAPI {
  api = new FakeAPI(ways);
  onScreen("desktop");
  const Real = Request;
  vi.stubGlobal(
    "Request",
    class extends Real {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(typeof input === "string" ? new URL(input, "http://app.test") : input, init);
      }
    },
  );
  vi.stubGlobal("fetch", api.fetch);
  // jsdom lays nothing out and has none; the sheet of the kit asks for one.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.style.visibility = "";
  return api;
}

/** Leaves a session behind, as an earlier visit would have. */
export function signedInAs(name: string): void {
  api.cookie = name;
  if (api.mark) localStorage.setItem(api.mark, `${++marks}`);
}
let marks = 0;
