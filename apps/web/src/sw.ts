/// <reference lib="webworker" />
/**
 * Makes the app installable, and says in our own words that there is no connection (LSN-13). It
 * keeps the files of the app, whose names change with what is in them, and the offline page. The
 * scripts of the pages that nobody has opened yet it fetches ahead, one after the other: a release
 * takes them from the server, and whoever listens could then open none without loading the page anew,
 * which ends the sound (LSN-12).
 *
 * Never a page, an answer of the API, a text of a translation or sound: something withdrawn has to
 * be gone (S35), and what a person listened to is nobody's to find on the device. So it lets
 * everything else through without looking at it.
 */
import { addressOf } from "~/lib/addresses";
import { LANGUAGES } from "~/lib/i18n/languages";
import { inLanguage } from "~/lib/paths";
import { FETCH_AHEAD } from "~/lib/worker-message";

declare const self: ServiceWorkerGlobalScope;
/** Put in by the build (tools/scripts.ts). */
declare const __RELEASE__: string;
/** The scripts and styles of this release, by their addresses. */
declare const __FILES__: readonly string[];

const MINE = "qp-app-";
const CACHE = MINE + __RELEASE__;
/** The page for an address without a language: it leads on to one whose offline page is here. */
const CHOOSER = "/";

const offline = ({ pathname, search }: URL): string => {
  const { language, kind, isMangled } = addressOf(pathname);
  // Without a connection, too, the token of a link leaves the address first.
  const hasToken = kind === "link" && (search !== "" || isMangled);
  return language && !hasToken ? inLanguage(language, "/offline") : CHOOSER;
};

async function prepare(): Promise<void> {
  const cache = await caches.open(CACHE);
  const pages = [CHOOSER, ...LANGUAGES.map((language) => inLanguage(language, "/offline"))];
  await cache.addAll(pages.map((page) => new Request(page, { cache: "reload" })));
}

/** The files of the release before go, and nothing that is open needs them any more. */
async function takeOver(): Promise<void> {
  const old = (await caches.keys()).filter((name) => name.startsWith(MINE) && name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.registration.navigationPreload?.enable();
  // The page that started the first worker gets its files from here too, without being loaded anew.
  await self.clients.claim();
}

async function page(event: FetchEvent): Promise<Response> {
  try {
    const early = (await event.preloadResponse) as Response | undefined;
    return early ?? (await fetch(event.request));
  } catch (error) {
    const kept = await caches.match(offline(new URL(event.request.url)), {
      cacheName: CACHE,
    });
    if (!kept) throw error;
    return kept;
  }
}

async function file(event: FetchEvent): Promise<Response> {
  // Wherever it is: a page of the new release can still have the worker of the last one, while the new
  // worker waits and fetches ahead. The names tell the releases apart.
  const kept = await caches.match(event.request);
  if (kept) return kept;
  const cache = await caches.open(CACHE);
  const answer = await fetch(event.request);
  if (answer.status === 200) event.waitUntil(cache.put(event.request, answer.clone()));
  return answer;
}

let isFetching = false;
/** What is not here yet of this release. The next page goes on where this one ends. */
async function fetchAhead(): Promise<void> {
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  if (isFetching || connection?.saveData) return;
  isFetching = true;
  try {
    const cache = await caches.open(CACHE);
    for (const path of __FILES__) {
      if (await cache.match(path)) continue;
      // One at a time, and after whatever a page or the sound asks for.
      const answer = await fetch(path, { priority: "low" });
      // This release is gone from the server, and the rest of it too.
      if (answer.status !== 200) return;
      await cache.put(path, answer);
    }
  } catch {
    // No connection.
  } finally {
    isFetching = false;
  }
}

self.addEventListener("install", (event) => event.waitUntil(prepare()));
self.addEventListener("activate", (event) => event.waitUntil(takeOver()));
self.addEventListener("message", (event) => {
  if (event.data === FETCH_AHEAD) event.waitUntil(fetchAhead());
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(event));
  // Not a part of a file, which is how a browser asks for sound.
  else if (url.pathname.startsWith("/assets/") && !request.headers.has("Range")) {
    event.respondWith(file(event));
  }
});
