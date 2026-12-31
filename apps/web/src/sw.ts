/// <reference lib="webworker" />
/**
 * Makes the app installable, and says in our own words that there is no connection (LSN-13). It
 * keeps the files of the app, whose names change with what is in them, and the offline page.
 *
 * Never a page, an answer of the API, a text of a translation or sound: something withdrawn has to
 * be gone (S35), and what a person listened to is nobody's to find on the device. So it lets
 * everything else through without looking at it.
 */
import { LANGUAGES } from "~/lib/i18n/languages";
import { inLanguage, languageOf } from "~/lib/paths";

declare const self: ServiceWorkerGlobalScope;
/** Put in by the build (tools/scripts.ts). */
declare const __RELEASE__: string;

const MINE = "qp-app-";
const CACHE = MINE + __RELEASE__;
/** The page for an address without a language: it leads on to one whose offline page is here. */
const CHOOSER = "/";

const offline = (path: string): string => {
  const language = languageOf(path);
  return language ? inLanguage(language, "/offline") : CHOOSER;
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
}

async function page(event: FetchEvent): Promise<Response> {
  try {
    const early = (await event.preloadResponse) as Response | undefined;
    return early ?? (await fetch(event.request));
  } catch (error) {
    const kept = await caches.match(offline(new URL(event.request.url).pathname), {
      cacheName: CACHE,
    });
    if (!kept) throw error;
    return kept;
  }
}

async function file(event: FetchEvent): Promise<Response> {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(event.request);
  if (kept) return kept;
  const answer = await fetch(event.request);
  if (answer.status === 200) event.waitUntil(cache.put(event.request, answer.clone()));
  return answer;
}

self.addEventListener("install", (event) => event.waitUntil(prepare()));
self.addEventListener("activate", (event) => event.waitUntil(takeOver()));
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
