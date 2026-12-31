import { LANGUAGES, type Language } from "~/lib/i18n/languages";

/** How others write our languages in an address. */
const ALIASES: Record<string, Language> = {
  zh: "zh-Hans",
  "zh-cn": "zh-Hans",
  "zh-sg": "zh-Hans",
  "zh-hans-cn": "zh-Hans",
};

/**
 * The one way to write an address, or undefined when it is written so: one page with two addresses
 * is two pages for a search engine. The language in our spelling, no slash at the end and no two
 * in a row. Never "//evil.example", which a browser takes for another host.
 */
export function straight(pathname: string): string | undefined {
  const parts = pathname.split(/[/\\]+/).filter(Boolean);
  const first = parts[0]?.toLowerCase();
  if (first !== undefined) {
    const language = LANGUAGES.find((one) => one.toLowerCase() === first) ?? ALIASES[first];
    if (language) parts[0] = language;
  }
  const right = `/${parts.join("/")}`;
  return right === pathname ? undefined : right;
}
