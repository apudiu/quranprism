// Text versions: what they wait for, which is the newest, and how the pages read them.
import {
  getTextVersion,
  listAyahs,
  listSurahs,
  listTextSegments,
  listTextVersions,
  type Ayah,
  type SegmentView,
  type Surah,
  type TextVersionView,
} from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { directionOf } from "@qp/ui";
import { localDigits } from "@qp/ui/foundation";

import { LOCALE, format } from "~/lib/i18n";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { c } from "./text";

export type TextStateName = TextVersionView["state"];

/** In the order of its way. */
export const TEXT_STATES = [
  "importing",
  "checking",
  "building",
  "draft",
  "published",
  "withdrawn",
  "refused",
] as const satisfies readonly TextStateName[];

/** A job is at it. */
export const isWorking = (version: Pick<TextVersionView, "state">): boolean =>
  version.state === "importing" || version.state === "building";

/** Its text is there, in passages. */
export const isMade = (version: Pick<TextVersionView, "segment_count">): boolean =>
  version.segment_count > 0;

const time = (value: string | null): number => (value ? Date.parse(value) : -Infinity);

/**
 * The one that its publisher released last, whenever we got it (S77), among those that passed the
 * import check. The same rule as text_is_latest of the API, which a permission can depend on.
 */
export function newestOf(versions: readonly TextVersionView[]): TextVersionView | undefined {
  return versions
    .filter((one) => one.passed_at !== null && one.state !== "refused")
    .toSorted(
      (a, b) =>
        time(b.released_at) - time(a.released_at) ||
        time(b.created_at) - time(a.created_at) ||
        a.id.localeCompare(b.id),
    )[0];
}

const many = (count: number, one: "openOne" | "compareOne", other: "openMany" | "compareMany") =>
  count === 1 ? c(`texts.${one}`) : c(`texts.${other}`, { count: format.number(count) });

/** What has to happen next, in a few words; "" when nothing does. */
export function waitsFor(version: TextVersionView): string {
  if (isWorking(version)) return c(`texts.working.${version.state as "importing" | "building"}`);
  if (version.state === "checking") {
    return version.open_findings > 0
      ? many(version.open_findings, "openOne", "openMany")
      : c("texts.toEnd");
  }
  if (version.state === "draft") {
    return version.surahs_to_compare > 0
      ? many(version.surahs_to_compare, "compareOne", "compareMany")
      : c("texts.toPublish");
  }
  return "";
}

/** "Version 1.2", or what can be said while the file is not read. */
export const versionName = (version: Pick<TextVersionView, "version">): string =>
  version.version ? c("texts.version", { version: version.version }) : c("texts.noVersion");

/** What a job works at is asked for again and again, so that the page follows it by itself. */
export const ASK_AGAIN_MS = 2000;

export function useTextVersion(id: () => string): ApiQuery<TextVersionView> {
  return useApiQuery<TextVersionView>(() => {
    const version = id();
    return {
      queryKey: ["text-versions", version],
      queryFn: async ({ signal }) => {
        const one = await getTextVersion(version, { signal });
        return { ...one, problems: one.problems.map((said, n) => ({ ...said, id: String(n) })) };
      },
      pollEvery: (data) => (data && isWorking(data) ? ASK_AGAIN_MS : undefined),
    };
  });
}

/** All texts of an Edition, the newest first. */
export function useTextsOf(edition: () => string | undefined): ApiQuery<TextVersionView[]> {
  return useApiQuery<TextVersionView[]>(() => {
    const id = edition();
    return {
      queryKey: ["text-versions", { edition: id }],
      queryFn: ({ signal }) =>
        allOf((offset) =>
          listTextVersions({ limit: LARGEST_PAGE, offset, edition_id: id ?? "" }, { signal }),
        ),
      enabled: id !== undefined,
      pollEvery: (data) => (data?.some(isWorking) ? ASK_AGAIN_MS : undefined),
    };
  });
}

/** The 114 Surahs with their names. */
export const useSurahs = (): ApiQuery<(Omit<Surah, "id"> & { id: string; number: number })[]> =>
  useApiQuery(() => ({
    queryKey: ["surahs"],
    queryFn: async ({ signal }) =>
      (await listSurahs(undefined, { signal })).items.map(({ id, ...one }) => ({
        ...one,
        id: String(id),
        number: id,
      })),
  }));

export type SurahName = NonNullable<ReturnType<typeof useSurahs>["data"]>[number];

/** The Arabic of a Surah, from the route that listeners have. */
export function useAyahs(surah: () => number | undefined): ApiQuery<(Ayah & { id: string })[]> {
  return useApiQuery(() => {
    const number = surah();
    return {
      queryKey: ["ayahs", number],
      queryFn: async ({ signal }) =>
        (await listAyahs(number ?? 0, { signal })).items.map((one) => ({
          ...one,
          id: `${one.surah}:${one.number}`,
        })),
      enabled: number !== undefined,
    };
  });
}

export type Segment = SegmentView & { id: string };
export interface SurahText {
  /** False while the questions are open: then it is what was received, a row of the file for each. */
  made: boolean;
  items: Segment[];
}

/** The text of a Surah in one version. */
export function useSegments(
  version: () => string | undefined,
  surah: () => number | undefined,
): ApiQuery<SurahText> {
  return useApiQuery<SurahText>(() => {
    const [id, number] = [version(), surah()];
    return {
      queryKey: ["text-versions", id, "segments", number],
      queryFn: async ({ signal }) => {
        const { made, items } = await listTextSegments(
          id ?? "",
          { surah: number ?? 0 },
          { signal },
        );
        return {
          made,
          items: items.map((one) => ({ ...one, id: `${one.surah}:${one.ayah_from}` })),
        };
      },
      enabled: id !== undefined && number !== undefined,
    };
  });
}

/** "2:255", or "2:26-27" for Ayahs that belong together. */
export const ayahText = (surah: number, from: number, to = from): string =>
  localDigits(to > from ? `${surah}:${from}-${to}` : `${surah}:${from}`, LOCALE);

/** What a text in this language says about itself: its voice, its typeface and its direction. */
export const written = (tag: string): { lang: string; dir: "ltr" | "rtl" } => ({
  lang: tag,
  dir: directionOf(tag),
});
