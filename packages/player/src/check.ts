import type { Item, Layer, Position, Setup, SurahAnswer, Track } from "./contracts";

export const ARABIC = "ar";

/** How many Ayahs each Surah has (Hafs, as in the pinned Tanzil text). Place 0 is Surah 1. */
const AYAHS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112,
  78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37,
  35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52,
  44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8,
  8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

/** The volume of the listener. What is no number is the volume that nobody touched. */
export const readVolume = (volume: number): number =>
  Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : 100;

/** 0 for a Surah that does not exist. */
export const ayahsOf = (surah: number): number => AYAHS[surah - 1] ?? 0;

/** Surah 9 has none, and in Surah 1 it is Ayah 1 (`PB-21`). */
export const hasBismillah = (surah: number): boolean => surah !== 1 && surah !== 9;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, from: number, to: number): value is number =>
  Number.isInteger(value) && (value as number) >= from && (value as number) <= to;

export const isAyah = (surah: unknown, ayah: unknown): boolean =>
  isWhole(surah, 1, AYAHS.length) && isWhole(ayah, 1, ayahsOf(surah));

const isItem = (value: unknown): value is Item =>
  isObject(value) &&
  isAyah(value.surah_from, value.ayah_from) &&
  isAyah(value.surah_to, value.ayah_to) &&
  ((value.surah_from as number) < (value.surah_to as number) ||
    (value.surah_from === value.surah_to &&
      (value.ayah_from as number) <= (value.ayah_to as number)));

const isLayer = (value: unknown): value is Layer =>
  isObject(value) &&
  typeof value.language === "string" &&
  value.language !== "" &&
  typeof value.volume_pct === "number" &&
  value.volume_pct >= 0 &&
  value.volume_pct <= 100;

/** A setup from an address, the device or the API. Null if it cannot be played as it is. */
export function readSetup(value: unknown): Setup | null {
  if (!isObject(value)) return null;
  const { items, layers, reciters, pause_language_ms, pause_passage_ms } = value;
  if (!Array.isArray(items) || items.length === 0 || !items.every(isItem)) return null;
  if (!Array.isArray(layers) || layers.length === 0 || !layers.every(isLayer)) return null;
  const languages = layers.map((layer) => layer.language);
  if (new Set(languages).size !== languages.length || languages.indexOf(ARABIC) > 0) return null;
  if (!isObject(reciters)) return null;
  for (const cells of Object.values(reciters)) {
    if (!isObject(cells) || Object.values(cells).some((slug) => typeof slug !== "string"))
      return null;
  }
  if (!isWhole(pause_language_ms, 0, 10_000) || !isWhole(pause_passage_ms, 0, 10_000)) return null;
  return {
    items,
    layers,
    reciters: reciters as Setup["reciters"],
    pause_language_ms,
    pause_passage_ms,
  };
}

/** A position from the device or the API. Whether it fits the setup is seen when it is used. */
export function readPosition(value: unknown): Position | null {
  if (!isObject(value)) return null;
  const { item_index, surah, ayah, language, reciter, offset_ms, updated_at } = value;
  const { passage_from: from, passage_to: to } = value;
  if (!isWhole(item_index, 0, Number.MAX_SAFE_INTEGER) || !isAyah(surah, ayah)) return null;
  if (typeof language !== "string" || typeof updated_at !== "string") return null;
  if (!isWhole(offset_ms, 0, Number.MAX_SAFE_INTEGER)) return null;
  const hasPassage =
    isWhole(from, 1, ayah as number) && isWhole(to, ayah as number, ayahsOf(surah as number));
  return {
    item_index,
    surah: surah as number,
    ayah: ayah as number,
    language,
    reciter: typeof reciter === "string" ? reciter : null,
    offset_ms,
    passage_from: hasPassage ? from : null,
    passage_to: hasPassage ? to : null,
    updated_at,
  };
}

const isTrack = (track: unknown): track is Track =>
  isObject(track) &&
  typeof track.duration_ms === "number" &&
  Number.isFinite(track.duration_ms) &&
  track.duration_ms > 0 &&
  Number.isFinite(track.loudness_lufs) &&
  typeof track.url === "string" &&
  track.url !== "";

const hasWords = ({ text }: Track): boolean =>
  isObject(text) && Array.isArray(text.runs) && Array.isArray(text.notes);

/**
 * What is wrong with an answer, or null. It is refused as a whole and never repaired: a hole
 * would be an Ayah that nobody hears, and an overlap one that is heard twice (`CMP-4`).
 */
export function faultIn(
  answer: SurahAnswer,
  asked: { surah: number; language: string; slug: string },
): "unsound" | "text" | null {
  if (!isObject(answer) || !isObject(answer.reciter) || !Array.isArray(answer.tracks))
    return "unsound";
  const { reciter, surah, tracks, bismillah } = answer;
  if (surah !== asked.surah) return "unsound";
  if (reciter.slug !== asked.slug || reciter.language !== asked.language) return "unsound";
  let next = 1;
  for (const track of tracks) {
    if (!isTrack(track) || track.ayah_from !== next) return "unsound";
    if (!isWhole(track.ayah_to, next, ayahsOf(surah))) return "unsound";
    next = track.ayah_to + 1;
  }
  if (next !== ayahsOf(surah) + 1) return "unsound";
  if (bismillah && (!hasBismillah(surah) || !isTrack(bismillah))) return "unsound";
  // Nobody hears a translation whose words cannot be shown (`REC-15`).
  if (asked.language !== ARABIC) {
    if (answer.text_version === null) return "text";
    if (![...tracks, ...(bismillah ? [bismillah] : [])].every(hasWords)) return "text";
  }
  return null;
}
