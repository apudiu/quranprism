/**
 * Around every page: which address it is, what the browser may load, and how long it may be kept.
 * One page is made for everybody (V1-CONTRACTS 8). Nothing here reads a cookie, the language or the
 * address of whoever asks.
 */
import { createHash, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

import type { StartMiddleware } from "@solidjs/vite-plugin";
import manifest from "virtual:solid-manifest";

import { addressOf, isAccountPage, straight } from "~/lib/addresses";
import { loadEveryText, takenFiles } from "~/lib/i18n";
import { LAST_RESORT, type Language } from "~/lib/i18n/languages";
import { isPage } from "~/lib/pages";
import { inLanguage, languageOf } from "~/lib/paths";
import { Router } from "~/router";
import { connect } from "~/server/api";
import { pageFailed } from "~/server/log";
import {
  accountChooser,
  appManifest,
  chooserPage,
  failedPage,
  mailLinkPage,
  offlinePage,
  type PlainPage,
} from "~/server/plain";
import { policy, withoutNonce } from "~/server/policy";
import { readSettings } from "~/server/settings";
import { standIn } from "~/server/stand-in";

const settings = readSettings();
connect(settings);
const textsAreThere = loadEveryText();

/** Asked by whatever keeps the server running. */
const HEALTH = "/hc";

const ALWAYS = {
  "X-Content-Type-Options": "nosniff",
  // An address here can say what somebody listens to, or hold the token of a link.
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};
const KEPT_BY_NOBODY = { "Cache-Control": "no-store" };
/** A page of an account, though it says nothing about anybody, and whatever is not known to be public. */
const FOR_ONE = { "Cache-Control": "private, no-store" };
/**
 * A browser asks each time whether it changed. The CDN keeps it for a minute, as the API lets it
 * keep the catalog: something withdrawn is gone within five (S35). Never an old one meanwhile.
 */
const KEPT_BY_THE_CDN = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "CDN-Cache-Control": "public, max-age=60",
};

const brotli = promisify(brotliCompress);
const zip = promisify(gzip);

/** The page as this browser takes it, or that it has it already. */
async function sent(
  request: Request,
  body: string,
  status: number,
  headers: Record<string, string>,
): Promise<Response> {
  const all: Record<string, string> = { ...ALWAYS, ...headers, Vary: "Accept-Encoding" };
  if (headers["Cache-Control"]?.includes("no-store") !== true) {
    all.ETag = `W/"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`;
    const has = request.headers.get("If-None-Match")?.split(/\s*,\s*/);
    if (status === 200 && has?.includes(all.ETag)) {
      return new Response(null, { status: 304, headers: all });
    }
  }
  const takes = request.headers.get("Accept-Encoding") ?? "";
  if (/\bbr\b(?!\s*;\s*q=0(?:\.0*)?(?:,|$))/.test(takes)) {
    // 4 ms for a page of 85 kB, and a sixth smaller than with half a millisecond: the CDN asks once a minute.
    const params = { [constants.BROTLI_PARAM_QUALITY]: 10 };
    const small = await brotli(body, { params });
    return new Response(small, { status, headers: { ...all, "Content-Encoding": "br" } });
  }
  if (/\bgzip\b(?!\s*;\s*q=0(?:\.0*)?(?:,|$))/.test(takes)) {
    return new Response(await zip(body), {
      status,
      headers: { ...all, "Content-Encoding": "gzip" },
    });
  }
  return new Response(body, { status, headers: all });
}

const HTML = { "Content-Type": "text/html; charset=utf-8" };
const from = { api: import.meta.env.VITE_API_BASE_URL, media: settings.mediaOrigins };

const plain = (
  request: Request,
  page: PlainPage,
  status = 200,
  kept: Record<string, string> = status < 500 ? KEPT_BY_THE_CDN : KEPT_BY_NOBODY,
): Promise<Response> =>
  sent(request, page.html, status, {
    ...HTML,
    ...kept,
    "Content-Security-Policy": policy(page.scripts, page.styles, from),
  });

/** The texts that the page needs, for the browser to load beside the app and not after it. */
function textLinks(): string {
  return takenFiles()
    .map((file) => {
      const chunk = "resolve" in manifest ? undefined : manifest[file.slice(1)];
      const load = chunk ? ` rel="modulepreload" href="/${chunk.file}"` : "";
      return `<link${load} data-texts="${file}">`;
    })
    .join("");
}

const own = (path: string, language: Language): boolean =>
  path === inLanguage(language, "/offline") || path === inLanguage(language, "/app.webmanifest");

const forEverybody: StartMiddleware = async (event, next) => {
  const { request } = event;
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...ALWAYS, Allow: "GET, HEAD" } });
  }
  if (path === HEALTH) return new Response("ok", { headers: { ...ALWAYS, ...KEPT_BY_NOBODY } });
  await textsAreThere;

  const language = languageOf(path);
  if (language && own(path, language)) {
    if (path.endsWith("/offline")) return plain(request, offlinePage(language));
    return sent(request, JSON.stringify(appManifest(language)), 200, {
      ...KEPT_BY_THE_CDN,
      "Content-Type": "application/manifest+json",
    });
  }
  const data = standIn(path);
  if (data)
    return sent(request, data, 200, { ...KEPT_BY_THE_CDN, "Content-Type": "application/json" });
  // The files that are there were given before this. A page in the place of a script of the last
  // release would break the app that asks for it.
  if (path.startsWith("/assets/")) {
    return new Response(null, { status: 404, headers: { ...ALWAYS, ...KEPT_BY_NOBODY } });
  }
  const address = addressOf(path);
  const isPublic = address.kind === "public";
  // First, however it is written: the app never sees an address with a token in it, and no other
  // address of ours carries it on. This page takes it out.
  if (address.kind === "link" && (!address.language || address.isMangled || url.search)) {
    const page = mailLinkPage(address.language ?? LAST_RESORT, address.path);
    return plain(request, page, 200, FOR_ONE);
  }
  const right = straight(path);
  if (right !== undefined) {
    const headers = {
      ...ALWAYS,
      ...(isPublic ? KEPT_BY_THE_CDN : FOR_ONE),
      Location: right + url.search,
    };
    return new Response(null, { status: 308, headers });
  }
  if (!language && isAccountPage(path)) {
    return plain(request, accountChooser(path, url.search), 200, FOR_ONE);
  }
  if (!language) {
    const page = chooserPage(settings.webOrigin, path, url.search);
    const isThere = isPage(inLanguage("en", path));
    return plain(request, page, isThere ? 200 : 404, isPublic ? KEPT_BY_THE_CDN : FOR_ONE);
  }

  const nonce = randomUUID();
  // In development vite puts scripts of its own into the page.
  if (import.meta.env.PROD) event.nonce = nonce;
  event.locals.webOrigin = settings.webOrigin;
  if (!isPublic) event.locals.isPrivate = true;
  const failed = (status: number, error: unknown): void => {
    const route = Router.match(path).at(-1)?.pattern ?? "";
    console.error(pageFailed({ route, status, search: url.searchParams }, error));
  };
  let response: Response;
  try {
    response = await next();
  } catch (error) {
    failed(503, error);
    return plain(request, failedPage(language), 503);
  }
  const { failure } = event.locals;
  if (failure !== undefined || response.status >= 500) failed(response.status, failure);
  if (!response.headers.get("Content-Type")?.includes("text/html")) {
    // A page that leads on, or says nothing.
    for (const [name, value] of Object.entries(ALWAYS)) response.headers.set(name, value);
    return response;
  }
  const page = withoutNonce(await response.text(), nonce);
  // At the end: between the parts of the head Solid would not find its own again.
  const html = page.html.replace("</head>", `${textLinks()}$&`);
  const isKept = response.status < 500 && event.locals.isPrivate !== true;
  return sent(request, html, response.status, {
    ...HTML,
    ...(isKept ? KEPT_BY_THE_CDN : event.locals.isPrivate ? FOR_ONE : KEPT_BY_NOBODY),
    ...(import.meta.env.PROD && {
      "Content-Security-Policy": policy(page.scripts, page.styles, from),
    }),
  });
};

export default forEverybody;
