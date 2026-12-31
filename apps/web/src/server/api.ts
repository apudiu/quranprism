import { configure } from "@qp/api-client";
import { getRequestEvent } from "@solidjs/web";

import type { Settings } from "~/server/settings";

/** Longer than the API ever needs, and shorter than a person waits for a page. */
const LONGEST_MS = 5_000;

/**
 * How the server asks the API for a page. It hands on the country of whoever asked for the page and
 * nothing else of them (SRC-8), does not wait for ever, and notes an answer that is not for
 * everybody: a page made of it is not either.
 */
export function apiFetch(
  { apiOrigin, countryHeader }: Settings,
  ask: typeof fetch,
): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin !== apiOrigin) return ask(request);
    const event = getRequestEvent();
    const country = countryHeader && event?.request.headers.get(countryHeader);
    if (country) request.headers.set(countryHeader, country);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(LONGEST_MS)]);
    const answer = await ask(request, { signal });
    if (event && /\bprivate\b|\bno-store\b/i.test(answer.headers.get("Cache-Control") ?? "")) {
      event.locals.isPrivate = true;
    }
    return answer;
  };
}

/** Once, when the server starts. */
export function connect(settings: Settings): void {
  // The client asks with the fetch of the server, and has no other way in.
  globalThis.fetch = apiFetch(settings, globalThis.fetch) as typeof fetch;
  configure({ baseUrl: settings.apiOrigin });
}
