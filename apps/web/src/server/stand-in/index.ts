// Until the API has its Surahs (C7): the answer of GET /v1/surahs, from a file. This folder goes then.
import { LANGUAGES, type Language } from "~/lib/i18n/languages";
import type { Surah } from "~/lib/surahs";

import surahs from "./surahs.json";

export const surahList = (language: Language): Surah[] =>
  surahs.map(({ meanings, revelation_place, ...surah }) => ({
    ...surah,
    revelation_place: revelation_place as Surah["revelation_place"],
    meaning: meanings[language],
    meaning_reviewed: false,
  }));

const ADDRESS = /^\/stand-in\/surahs\.([\w-]+)\.json$/;

/** What stands at an address under /stand-in, as text. */
export function standIn(path: string): string | undefined {
  const language = LANGUAGES.find((one) => one === ADDRESS.exec(path)?.[1]);
  return language && JSON.stringify(surahList(language));
}
