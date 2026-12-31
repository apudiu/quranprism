// Comparing a text Surah by Surah with the publisher's own page or book (S81).
import { listSurahsOfText, type SurahOfText, type TextVersionView } from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";

import { useAskNow } from "~/lib/ask-now";
import type { Segment } from "~/lib/catalog/texts";

import { words } from "./surahs.en";

export const s = createTranslator(words);

export type SurahRow = SurahOfText & { id: string; version: string };

const surahs = (version: string) => ({
  queryKey: ["text-versions", version, "surahs"],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<SurahRow[]> =>
    (await listSurahsOfText(version, { signal })).items.map((one) => ({
      ...one,
      id: `${version} ${one.surah}`,
      version,
    })),
});

export const useSurahsOfText = (
  version: () => string,
  isThere: () => boolean,
): ApiQuery<SurahRow[]> =>
  useApiQuery<SurahRow[]>(() => ({ ...surahs(version()), enabled: isThere() }));

/** The same, asked for a press: somebody else may have compared it since the page read it. */
export const useSurahsNow = () => useAskNow((version: string) => surahs(version));

export const isOpen = (one: SurahOfText): boolean => one.verdict !== "same";

/** The next one to compare: behind this Surah first, then from the start. */
export const nextToCompare = (all: readonly SurahOfText[], behind = 0): SurahOfText | undefined =>
  all.find((one) => isOpen(one) && one.surah > behind) ??
  all.find((one) => isOpen(one) && one.surah !== behind);

export const canCompare = (version: Pick<TextVersionView, "state">): boolean =>
  version.state === "draft" || version.state === "withdrawn";

/**
 * What this person wrote last for "compared with" in this text. What somebody else had in hand is
 * not offered: it would say for good that these words were compared with a book that nobody opened.
 */
export const lastWith = (all: readonly SurahOfText[], me: string | undefined): string | undefined =>
  all
    .filter(
      (one) =>
        one.compared_with !== "" &&
        one.compared_at !== null &&
        one.same_as === null &&
        me !== undefined &&
        one.compared_by === me,
    )
    .toSorted((a, b) => Date.parse(b.compared_at!) - Date.parse(a.compared_at!))[0]?.compared_with;

export interface ToCompare {
  id: string;
  /** The first Ayah that it was asked for. */
  ayah: number;
  segment: Segment | undefined;
  isOdd: boolean;
}

/** The Ayahs to compare and those that stand out, each passage once and in their order. */
export function toCompare(one: SurahOfText, segments: readonly Segment[]): ToCompare[] {
  const found = new Map<string, ToCompare>();
  const ayahs = [...new Set([...one.compare, ...one.odd_ayahs])].toSorted((a, b) => a - b);
  for (const ayah of ayahs) {
    const segment = segments.find((part) => part.ayah_from <= ayah && ayah <= part.ayah_to);
    const id = segment?.id ?? `lost ${ayah}`;
    const isOdd = one.odd_ayahs.includes(ayah) || (found.get(id)?.isOdd ?? false);
    found.set(id, { id, ayah: found.get(id)?.ayah ?? ayah, segment, isOdd });
  }
  return [...found.values()];
}
