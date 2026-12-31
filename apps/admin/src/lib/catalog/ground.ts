// What decides whether something of an Edition may be shown to listeners, read as a whole.
import {
  compareTextVersions,
  getSource,
  getTranslator,
  type CountryBlockView,
  type EditionView,
  type PermissionRecordView,
  type SourceView,
  type TextVersionView,
  type TranslatorView,
} from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";

import { createMemo } from "solid-js";

import { useMay } from "~/lib/account";

import { allowedNow, barrierOf, blockedIn, isNowhere } from "./allowed";
import { useBlocks, useRecordsOf } from "./queries";
import { isMade, newestOf, useTextsOf } from "./texts";

export interface Ground {
  source: SourceView;
  records: readonly PermissionRecordView[];
  blocks: readonly CountryBlockView[];
  isTranslatorDisabled: boolean;
  texts: readonly TextVersionView[];
}

export type Lack =
  | "source"
  | "permission"
  | "newest"
  | "translator"
  | "purge"
  | "text"
  | "disabled"
  | "numbering"
  | "comparison";

const coveringText = (edition: EditionView, ground: Ground): PermissionRecordView[] =>
  ground.records.filter(
    (one) =>
      one.status === "in_force" &&
      one.uses.includes("text_display") &&
      (one.whole_source || one.edition_ids.includes(edition.id)),
  );

/**
 * What of the permission for its text counts only while a text has the words and notes of the newest
 * one (S15, S98): nothing, everything, or what holds for some countries beside another permission.
 */
export function onlyForNewest(edition: EditionView, ground: Ground): "nothing" | "partly" | "all" {
  const covering = coveringText(edition, ground);
  const others = covering.filter((one) => !one.only_while_text_is_latest);
  if (covering.length === others.length || others.some((one) => one.worldwide)) return "nothing";
  return others.length > 0 ? "partly" : "all";
}

/** Whether a text has the words and notes of the newest one, as far as that is known. */
export type Words = "reading" | "same" | "other" | "unknown";

/** What neither the Edition nor its text can be published without (SRC-1, SRC-4). */
function lacksOfBoth(edition: EditionView, ground: Ground): Lack[] {
  const barrier = barrierOf(ground.source);
  if (barrier === "purging" || barrier === "purged") return ["purge"];
  const isCovered = coveringText(edition, ground).length > 0;
  return [
    ...(barrier === undefined ? [] : (["source"] as const)),
    ...(isCovered ? [] : (["permission"] as const)),
    ...(ground.isTranslatorDisabled ? (["translator"] as const) : []),
  ];
}

/** What is missing, by what the API asks for when somebody presses Publish. The text comes first. */
export function lacksOf(edition: EditionView, ground: Ground): Lack[] {
  const both = lacksOfBoth(edition, ground);
  if (both.includes("purge") || ground.texts.some((one) => one.state === "published")) return both;
  return [...both, "text"];
}

/** The same for one of its texts. */
export function lacksOfText(
  version: Pick<TextVersionView, "has_mapping" | "surahs_to_compare">,
  edition: EditionView,
  ground: Ground,
  words: Words,
): Lack[] {
  const both = lacksOfBoth(edition, ground);
  if (both.includes("purge")) return both;
  const isDemo = edition.state === "demo";
  const isTooOld = words === "other" && onlyForNewest(edition, ground) === "all";
  return [
    // In a demo the text of an Edition that is shown there needs no permission yet (SRC-16).
    ...both.filter((lack) => lack !== "permission" || !isDemo),
    ...(isTooOld && !isDemo ? (["newest"] as const) : []),
    ...(edition.state === "disabled" ? (["disabled"] as const) : []),
    ...(version.has_mapping === (edition.numbering === "other") ? [] : (["numbering"] as const)),
    ...(version.surahs_to_compare > 0 ? (["comparison"] as const) : []),
  ];
}

/** Whether what allows its text leaves no country, because each one is blocked. */
export function isBlockedEverywhere(
  edition: EditionView,
  ground: Ground,
  words: Words = "same",
): boolean {
  const counting = ground.records.filter(
    (one) => words !== "other" || !one.only_while_text_is_latest,
  );
  const grants = allowedNow(ground.source, counting, {
    edition: edition.id,
    blocked: blockedIn(ground.blocks, { source: ground.source.id, edition: edition.id }),
  }).get("text_display");
  return grants !== undefined && grants.every((grant) => isNowhere(grant.where));
}

/**
 * Whether one of these texts has the words and notes of the newest of their Edition, by the rule
 * of the API (text_is_latest). It says so only when it is asked to publish, so each older one is laid beside
 * the newest here, and only where a permission depends on it.
 */
export function useWordsOfNewest(
  edition: () => EditionView | undefined,
  ground: () => Ground | undefined,
  of: () => readonly TextVersionView[],
): { words: () => Words; refetch: () => void } {
  const asked = createMemo((): { newest: string; older: string[] } | undefined => {
    const [one, all] = [edition(), ground()];
    const newest = all && newestOf(all.texts)?.id;
    if (!one || !newest || onlyForNewest(one, all) === "nothing") return undefined;
    const made = of().filter(isMade);
    return made.length === 0 || made.some(({ id }) => id === newest)
      ? undefined
      : { newest, older: made.map(({ id }) => id) };
  });
  const answer = useApiQuery<{ isSame: boolean }>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const what = asked();
    return {
      queryKey: ["text-versions", what?.newest, "words of", what?.older],
      queryFn: async ({ signal }) => {
        const found = await Promise.all(
          (what?.older ?? []).map((id) =>
            compareTextVersions(id, { before: what?.newest ?? "" }, { signal }),
          ),
        );
        return { isSame: found.some((one) => one.same_words_and_notes) };
      },
      enabled: what !== undefined,
    };
  });
  return {
    words: () => {
      if (asked() === undefined) return "same";
      if (answer.error) return "unknown";
      if (!answer.data) return "reading";
      return answer.data.isSame ? "same" : "other";
    },
    refetch: () => answer.refetch(),
  };
}

export const useSourceOf = (id: () => string | undefined): ApiQuery<SourceView> =>
  useApiQuery<SourceView>(() => {
    const source = id();
    return {
      queryKey: ["sources", source],
      queryFn: ({ signal }) => getSource(source ?? "", { signal }),
      enabled: source !== undefined,
    };
  });

/**
 * All of it together, or nothing: a half would say that something is missing which is only not
 * read. Not everybody may see the Source: without the right nothing is asked for.
 */
export function useGround(edition: () => EditionView | undefined): {
  mayRead: () => boolean;
  source: ApiQuery<SourceView>;
  ground: ApiQuery<Ground>;
} {
  const may = useMay();
  const mayRead = (): boolean => may("source:view");
  const sourceId = (): string | undefined => (mayRead() ? edition()?.source_id : undefined);
  const source = useSourceOf(sourceId);
  const records = useRecordsOf(sourceId);
  const blocks = useBlocks(mayRead);
  const translator = useApiQuery<TranslatorView>(() => {
    const id = edition()?.translator_id;
    return {
      queryKey: ["translators", id],
      queryFn: ({ signal }) => getTranslator(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const texts = useTextsOf(() => edition()?.id);
  const ground: ApiQuery<Ground> = {
    get data(): Ground | undefined {
      if (!source.data || !records.data || !blocks.data || !translator.data || !texts.data) {
        return undefined;
      }
      return {
        source: source.data,
        records: records.data,
        blocks: blocks.data,
        isTranslatorDisabled: translator.data.is_disabled,
        texts: texts.data,
      };
    },
    get isPrevious() {
      return false;
    },
    get isPending() {
      return this.data === undefined && this.error === null;
    },
    get error() {
      return source.error ?? records.error ?? blocks.error ?? translator.error ?? texts.error;
    },
    refetch() {
      for (const one of [source, records, blocks, translator, texts]) one.refetch();
    },
  };
  return { mayRead, source, ground };
}
