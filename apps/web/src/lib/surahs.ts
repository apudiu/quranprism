import { inTime } from "@qp/app/in-time";
import { latinDigits } from "@qp/ui/foundation";
import { query } from "@solidjs/router";

import type { Language } from "~/lib/i18n/languages";

/** After this long nobody is waiting any more, and the page says that it did not come. */
const LONGEST_READ = 30_000;

/** As GET /v1/surahs answers it. */
export interface Surah {
  id: number;
  name_arabic: string;
  /** In Latin letters, without marks (S21): "Al-Fatihah". */
  name: string;
  meaning: string;
  /** Whether a speaker of the language has read the meaning (S49). */
  meaning_reviewed: boolean;
  revelation_place: "makkah" | "madinah";
  revelation_order: number;
  ayah_count: number;
}

/**
 * The 114 Surahs, with their meaning in a language. A page reads it as it is made, on the server
 * too: `const list = createMemo(() => surahs(locale()))`. What fails throws, and the place of the
 * page says so (PageBoundary).
 *
 * It comes from a file until the API has it: then this asks `listSurahs` and nothing else changes.
 */
export const surahs = query(async (language: Language): Promise<Surah[]> => {
  if (import.meta.env.SSR) {
    const { surahList } = await import("~/server/stand-in");
    return surahList(language);
  }
  return inTime(LONGEST_READ, async (signal) => {
    const answer = await fetch(`/stand-in/surahs.${language}.json`, { signal });
    if (!answer.ok) throw new Error(`the Surahs did not come: ${answer.status}`);
    return (await answer.json()) as Surah[];
  });
}, "surahs");

/** Letters without their marks, and without what is written between the parts of a name. */
const plain = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}\p{P}\s]/gu, "")
    .toLowerCase()
    .replace(/ٱ/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ی/g, "ي");

/** "2:255", "2 255" or "2.255": a Surah and an Ayah. */
const PLACE = /^(\d{1,3})\s*[:.\s-]\s*(\d{1,3})$/;

/** The Surahs that a search means: by number, by "2:255", or by a part of a name (LSN-10). */
export function findSurahs(
  list: readonly Surah[],
  typed: string,
): { found: Surah[]; ayah?: number } {
  const text = latinDigits(typed).trim();
  if (text === "") return { found: [...list] };
  const place = PLACE.exec(text);
  const number = place?.[1] ?? (/^\d+$/.test(text) ? text : undefined);
  if (number !== undefined) {
    const surah = list.find((one) => one.id === Number(number));
    const ayah = place ? Number(place[2]) : undefined;
    if (!surah || (ayah !== undefined && (ayah < 1 || ayah > surah.ayah_count))) {
      return { found: [] };
    }
    return { found: [surah], ayah };
  }
  const wanted = plain(text);
  if (wanted === "") return { found: [] };
  return {
    found: list.filter((surah) =>
      [surah.name, surah.name_arabic, surah.meaning].some((name) => plain(name).includes(wanted)),
    ),
  };
}
