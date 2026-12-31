// What decides whether something of an Edition may be shown to listeners, read as a whole.
import {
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

import { useMay } from "~/lib/account";

import { allowedNow, barrierOf, blockedIn, isNowhere } from "./allowed";
import { useBlocks, useRecordsOf } from "./queries";
import { useTextsOf } from "./texts";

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
  | "translator"
  | "purge"
  | "text"
  | "disabled"
  | "numbering"
  | "comparison";

/** What neither the Edition nor its text can be published without (SRC-1, SRC-4). */
function lacksOfBoth(edition: EditionView, ground: Ground): Lack[] {
  const barrier = barrierOf(ground.source);
  if (barrier === "purging" || barrier === "purged") return ["purge"];
  const isCovered = ground.records.some(
    (one) =>
      one.status === "in_force" &&
      one.uses.includes("text_display") &&
      (one.whole_source || one.edition_ids.includes(edition.id)),
  );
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
): Lack[] {
  const both = lacksOfBoth(edition, ground);
  if (both.includes("purge")) return both;
  return [
    // In a demo the text of an Edition that is shown there needs no permission yet (SRC-16).
    ...both.filter((lack) => lack !== "permission" || edition.state !== "demo"),
    ...(edition.state === "disabled" ? (["disabled"] as const) : []),
    ...(version.has_mapping === (edition.numbering === "other") ? [] : (["numbering"] as const)),
    ...(version.surahs_to_compare > 0 ? (["comparison"] as const) : []),
  ];
}

/** Whether what allows its text leaves no country, because each one is blocked. */
export function isBlockedEverywhere(edition: EditionView, ground: Ground): boolean {
  const grants = allowedNow(ground.source, ground.records, {
    edition: edition.id,
    blocked: blockedIn(ground.blocks, { source: ground.source.id, edition: edition.id }),
  }).get("text_display");
  return grants !== undefined && grants.every((grant) => isNowhere(grant.where));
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
