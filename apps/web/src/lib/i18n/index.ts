import { createFormatters, createTranslator, directionOf, type Formatters } from "@qp/ui";
import { getRequestEvent, isServer } from "@solidjs/web";
import { createSignal, untrack } from "solid-js";

import { LANGUAGES, LAST_RESORT, type Language } from "~/lib/i18n/languages";
import type { Translate } from "~/lib/i18n/types";
import { languageOf } from "~/lib/paths";

export type { Language } from "~/lib/i18n/languages";
export type { SameTexts, TextKey } from "~/lib/i18n/types";

/**
 * An area is a folder with a messages.en.ts, and one such file for each other language. A page
 * loads those of its areas, in one language alone.
 */
const files = import.meta.glob<object>(["/src/**/messages.*.ts", "!/src/**/*.test.*"], {
  import: "texts",
});

type Lookup = ReturnType<typeof createTranslator<Record<string, string>>>;
/** By the name of the file. On the server for as long as it runs. */
const loaded = new Map<string, Lookup>();
const loading = new Map<string, Promise<void>>();
/** The areas whose code is there, and that need their texts. */
const areas = new Set<string>();

const [browserLocale, setBrowserLocale] = createSignal<Language>(
  isServer ? LAST_RESORT : (languageOf(location.pathname) ?? LAST_RESORT),
  { ownedWrite: true },
);
/** Counts what was loaded late: a part that had no words is written again. */
const [late, setLate] = createSignal(0, { ownedWrite: true });

/** What a page took from here while the server made it, for the browser to load first. */
interface Taken {
  areas?: Set<string>;
}

/** The language of the page. On the server the address says it, and many pages are made at once. */
export function locale(): Language {
  if (!isServer) return browserLocale();
  const event = getRequestEvent();
  return (event && languageOf(new URL(event.request.url).pathname)) ?? LAST_RESORT;
}

export const direction = (): "ltr" | "rtl" => directionOf(locale());

const fileOf = (area: string, language: Language): string => `/src/${area}/messages.${language}.ts`;

function load(area: string, language: Language): Promise<void> {
  const key = fileOf(area, language);
  let running = loading.get(key);
  if (!running) {
    const read = files[key];
    if (!read) return Promise.reject(new Error(`there is no ${key}`));
    running = read().then(
      (texts) => {
        loaded.set(key, createTranslator(texts as Record<string, string>));
        if (!isServer) setLate((n) => n + 1);
      },
      (error: unknown) => {
        // Asked for again the next time.
        loading.delete(key);
        throw error;
      },
    );
    loading.set(key, running);
  }
  return running;
}

/** The texts of all areas that are in use, in a language. The way to another one begins here. */
export async function loadTexts(language: Language = untrack(locale)): Promise<void> {
  await Promise.all([...areas].map((area) => load(area, language)));
}

/** For the server, which answers in every language. */
export async function loadEveryText(): Promise<void> {
  await Promise.all(LANGUAGES.map((language) => loadTexts(language)));
}

/** The files with the texts of the page that is being made now (server.tsx). */
export function takenFiles(): string[] {
  const { areas: taken } = (getRequestEvent()?.locals ?? {}) as Taken;
  return [...(taken ?? [])].map((area) => fileOf(area, locale()));
}

/** Those of areas that the page in the browser was made with, by the names of their files. */
export async function loadTaken(names: readonly string[]): Promise<void> {
  for (const name of names) {
    const area = /^\/src\/(.+)\/messages\.[^/]+$/.exec(name)?.[1];
    if (area) areas.add(area);
  }
  await loadTexts();
}

/**
 * Goes over to another language, once its texts are there. `isWanted` is asked then, and may change
 * what goes with it, such as the address: in the same step, or Solid waits for the one with the other
 * for ever (solid-js 2.0.6).
 */
export async function showLanguage(language: Language, isWanted = () => true): Promise<void> {
  await loadTexts(language);
  if (isWanted()) setBrowserLocale(language);
}

function lookup(area: string): Lookup | undefined {
  const language = locale();
  if (isServer) {
    const locals = getRequestEvent()?.locals as Taken | undefined;
    if (locals) (locals.areas ??= new Set()).add(area);
    return loaded.get(fileOf(area, language));
  }
  late();
  const found = loaded.get(fileOf(area, language));
  // It could not be had, or the language changed under a part that was only just coming.
  if (!found) void load(area, language).catch(() => undefined);
  return found;
}

const pluralRules = new Map<Language, Intl.PluralRules>();
function categoryOf(language: Language, count: number): Intl.LDMLPluralRule {
  let rules = pluralRules.get(language);
  if (!rules) pluralRules.set(language, (rules = new Intl.PluralRules(language)));
  return rules.select(count);
}

/**
 * The texts of an area, by its folder: `const t = texts<typeof en>("lib/i18n")`, with the type
 * from its `messages.en.ts`. t("a.key") is read where it is shown, never once for good: the
 * language can change under it.
 */
export function texts<D extends object>(area: string): Translate<D> {
  areas.add(area);
  // The code of a page came after the page: what it says comes with it (lib/pages.ts waits).
  if (!isServer) void loadTexts().catch(() => undefined);
  const read = (key: string, args?: Record<string, unknown>): string => {
    const find = lookup(area) as ((key: string, args?: object) => string | undefined) | undefined;
    return find?.(key, args) ?? "";
  };
  return Object.assign(read, {
    plural: (group: string, count: number, args?: Record<string, unknown>): string => {
      const all = { ...args, count: format.number(count) };
      return read(`${group}.${categoryOf(locale(), count)}`, all) || read(`${group}.other`, all);
    },
  }) as unknown as Translate<D>;
}

/** Day first in English, as most of the world writes a date. */
const REGION: Record<Language, string> = {
  en: "en-GB",
  fr: "fr",
  "zh-Hans": "zh-Hans",
  fa: "fa",
  bn: "bn",
};
/** For what takes a locale and not one of our languages, such as the parts of the kit. */
export const regionOf = (language: Language): string => REGION[language];

const formatters = new Map<Language, Formatters>();
function formattersOf(language: Language): Formatters {
  let made = formatters.get(language);
  if (!made) formatters.set(language, (made = createFormatters(REGION[language])));
  return made;
}

/** Numbers and dates as the language of the page writes them (LOC-10). */
export const format: Formatters = {
  number: (value) => formattersOf(locale()).number(value),
  date: (value) => formattersOf(locale()).date(value),
  dateTime: (value) => formattersOf(locale()).dateTime(value),
  plural: (count, forms) => formattersOf(locale()).plural(count, forms),
};
