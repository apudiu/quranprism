// Without Solid, the kit and the texts: the small scripts inside a page use this too.

/** The languages of the interface (LOC-1), as they stand in an address. */
export const LANGUAGES = ["en", "fr", "zh-Hans", "fa", "bn"] as const;
export type Language = (typeof LANGUAGES)[number];

/** For whoever reads none of them. */
export const LAST_RESORT: Language = "en";

/** Each in its own words: who looks for one may read no other. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  fr: "Français",
  "zh-Hans": "简体中文",
  fa: "فارسی",
  bn: "বাংলা",
};

/**
 * Ours for a language as a browser names it: "fr-CA", "zh-TW". Whoever reads Traditional
 * Chinese reads Simplified sooner than English.
 */
export function ours(tag: string): Language | undefined {
  const base = tag.toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.find((language) => language.toLowerCase().split("-")[0] === base);
}

/** What was chosen, then what the browser says, then English (LOC-4). */
export function choose(chosen: string | null, wanted: readonly string[]): Language {
  const kept = LANGUAGES.find((language) => language === chosen);
  if (kept) return kept;
  for (const tag of wanted) {
    const found = ours(tag);
    if (found) return found;
  }
  return LAST_RESORT;
}

const KEY = "qp.web.language";

/** What somebody chose on this device. Reading a page in a language is no choice. */
export function chosenLanguage(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    // Blocked: the browser decides each time.
    return null;
  }
}

export function keepLanguage(language: Language): void {
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // As above. The address still says it.
  }
}
