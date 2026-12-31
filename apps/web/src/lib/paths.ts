// Every address begins with the language of the interface (LOC-5).
import { LANGUAGES, type Language } from "~/lib/i18n/languages";

/** The language that an address names. */
export function languageOf(path: string): Language | undefined {
  const first = path.split("/")[1];
  return LANGUAGES.find((language) => language === first);
}

/** "/fr/surah/2" is "/surah/2" in every language, and "/fr" is "/". */
export function withoutLanguage(path: string): string {
  const language = languageOf(path);
  return (language ? path.slice(language.length + 1) : path) || "/";
}

/** "/surah/2" in a language; "/" is its first page. */
export const inLanguage = (language: Language, path: string): string =>
  `/${language}${path === "/" ? "" : path}`;
