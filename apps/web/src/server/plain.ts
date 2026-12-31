// The pages that have to work without the app: before a language is known, and without a connection.
import { directionOf } from "@qp/ui";
import choose from "virtual:inline/choose";
import start from "virtual:inline/start";

import { texts } from "~/lib/i18n";
import { LANGUAGES, LANGUAGE_NAMES, LAST_RESORT, type Language } from "~/lib/i18n/languages";
import { inLanguage } from "~/lib/paths";

import type { texts as en } from "./messages.en";

export const t = texts<typeof en>("server");

/** The colours of packages/ui/src/tokens.css, and the fonts of the device: nothing else is loaded. */
const STYLE = `:root{color-scheme:light dark;--page:#fffdf8;--ink:#1b211a;--ink-2:#4a5046;--brand:#14452f}
:root[data-theme=light]{color-scheme:light}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--page:#121d16;--ink:#f3ecdb;--ink-2:#c6c0ac;--brand:#dcb867}}
:root[data-theme=dark]{color-scheme:dark;--page:#121d16;--ink:#f3ecdb;--ink-2:#c6c0ac;--brand:#dcb867}
body{margin:0;padding:3rem 1.5rem;background:var(--page);color:var(--ink);font:1rem/1.5 system-ui,sans-serif}
main{max-width:32rem;margin:auto}h1{margin:0 0 1rem;font-size:1.625rem;line-height:1.4}
p{margin:0 0 1rem;color:var(--ink-2)}ul{margin:0;padding:0;list-style:none}
a{display:inline-block;padding:.625rem 0;color:var(--brand);font-weight:600}`;

const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

/** A page, and what in it may run. */
export interface PlainPage {
  html: string;
  scripts: string[];
  styles: string[];
}

function page(
  language: Language,
  title: string,
  body: string,
  scripts: string[],
  head = "",
): PlainPage {
  return {
    html: `<!doctype html><html lang="${language}" dir="${directionOf(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped(title)}</title>${head}<link rel="icon" href="/favicon.ico" sizes="32x32"><style>${STYLE}</style>${scripts.map((script) => `<script>${script}</script>`).join("")}</head><body><main>${body}</main></body></html>`,
    scripts,
    styles: [STYLE],
  };
}

/** Of a page in every language, for a search engine. */
export const alternates = (origin: string, path: string): { language: string; href: string }[] => [
  ...LANGUAGES.map((language) => ({ language, href: origin + inLanguage(language, path) })),
  { language: "x-default", href: origin + path },
];

/**
 * A page whose script leads on to a page in a language. The same for everybody, so that it can be kept,
 * and whoever has no script chooses here.
 */
function leadsOn(
  language: Language,
  path: string,
  search: string,
  head: string,
  hint = "",
): PlainPage {
  const links = LANGUAGES.map(
    (one) =>
      `<li><a href="${escaped(inLanguage(one, path) + search)}" lang="${one}" dir="${directionOf(one)}">${LANGUAGE_NAMES[one]}</a></li>`,
  );
  const name = "quranprism";
  return page(
    language,
    name,
    `<h1>${name}</h1>${hint}<ul>${links.join("")}</ul>`,
    [start, choose],
    head,
  );
}

/** An address without a language. */
export const chooserPage = (origin: string, path: string, search: string): PlainPage =>
  leadsOn(
    LAST_RESORT,
    path,
    search,
    alternates(origin, path)
      .map(
        ({ language, href }) =>
          `<link rel="alternate" hreflang="${language}" href="${escaped(href)}">`,
      )
      .join(""),
  );

const NOT_FOUND_BY_ANYBODY = '<meta name="robots" content="noindex">';

/** An address of an account without a language. */
export const accountChooser = (path: string, search: string): PlainPage =>
  leadsOn(LAST_RESORT, path, search, NOT_FOUND_BY_ANYBODY);

/**
 * What a link in a mail leads to first. The script takes the token out of the address before the app is
 * there, and it stands nowhere in this page.
 */
export const mailLinkPage = (language: Language, path: string): PlainPage =>
  leadsOn(
    language,
    path,
    "",
    NOT_FOUND_BY_ANYBODY,
    `<noscript><p>${escaped(t("link.noScript"))}</p></noscript>`,
  );

/** What the service worker shows when nothing can be had. The address stays, and the link tries it again. */
export const offlinePage = (language: Language): PlainPage =>
  page(
    language,
    t("offline.title"),
    `<h1>${escaped(t("offline.title"))}</h1><p>${escaped(t("offline.text"))}</p><a href="">${escaped(t("offline.again"))}</a>`,
    [start],
  );

/** When not even the frame of a page could be made. */
export const failedPage = (language: Language): PlainPage =>
  page(
    language,
    t("failed.title"),
    `<h1>${escaped(t("failed.title"))}</h1><p>${escaped(t("failed.text"))}</p><a href="">${escaped(t("offline.again"))}</a>`,
    [start],
  );

/** What a phone needs to put the app on its first screen (LSN-13). */
export const appManifest = (language: Language) => ({
  // One app, whatever its language: another one would be installed beside it.
  id: "/",
  start_url: inLanguage(language, "/"),
  scope: "/",
  name: "quranprism",
  short_name: "quranprism",
  description: t("app.description"),
  lang: language,
  dir: directionOf(language),
  display: "standalone",
  background_color: "#fffdf8",
  theme_color: "#12382a",
  icons: [
    { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icons/app-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
    { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
  ],
});
