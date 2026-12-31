import { LOCALE } from "~/lib/i18n";

const names = new Intl.DisplayNames(LOCALE, { type: "language", fallback: "code" });

/**
 * "fr" as "French". The API gives only the code beside a Translator or an Edition, and not everybody
 * who may see those may see the list of languages.
 */
export function languageName(tag: string): string {
  try {
    return names.of(tag) ?? tag;
  } catch {
    return tag;
  }
}
