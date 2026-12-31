// The questions of a text: what is marked in it, and how one of thousands is found again.
import type {
  JoinedPassage,
  ListTextFindingsParams,
  PageTextFindingView,
  ReceivedText,
  TextFindingView,
  UnclearPlace,
} from "@qp/api-client";
import { createTranslator } from "@qp/ui";

import { rangeOf, rangesOf, roundBrackets, type Range } from "~/lib/catalog/marks";
import { ayahText } from "~/lib/catalog/texts";
import { LARGEST_PAGE } from "~/lib/pages";

import { unseenName, type Mark } from "./Raw";
import { words } from "./questions.en";

export const q = createTranslator(words);

export type Kind = TextFindingView["kind"];
export const KINDS = Object.keys(words.kinds) as Kind[];
/** Answered with "it is right as it stands", or not at all. */
export type YesKind = keyof typeof words.yes;
export const isYesKind = (kind: Kind): kind is YesKind => Object.hasOwn(words.yes, kind);

/** Findings that are alike: one kind, and what was found there. */
export interface Group {
  kind: Kind;
  pattern: string;
}

const isWhy = (one: string): one is UnclearPlace["why"] => Object.hasOwn(words.why, one);

const isJoinedBy = (one: string): one is keyof typeof words.joinedBy =>
  Object.hasOwn(words.joinedBy, one);

/** What the findings of a group have in common; "" where the kind says it all. */
export function patternText({ kind, pattern }: Group): string {
  const parts = pattern.split(" ").filter(Boolean);
  if (kind === "reading") {
    return parts.map((one) => (isWhy(one) ? q(`why.${one}`) : one)).join("; ");
  }
  if (kind === "joined") {
    return parts.map((one) => (isJoinedBy(one) ? q(`joinedBy.${one}`) : one)).join("; ");
  }
  if (kind === "characters") return parts.map(unseenName).join(", ");
  return kind === "markup" ? pattern : "";
}

/** Whether the API answers many of them at once (S80). A number of another Ayah never is. */
export const canGoTogether = ({ kind, pattern }: Group): boolean =>
  pattern !== "" &&
  canAskFor(pattern) &&
  (kind === "markup" ||
    kind === "characters" ||
    (kind === "reading" && !pattern.split(" ").includes("other_number")));

/** The API takes no longer pattern, as three long tags of a web page make. */
const LONGEST_PATTERN = 400;
export const canAskFor = (pattern: string): boolean =>
  Array.from(pattern).length <= LONGEST_PATTERN;

/** The place in the Quran, or "Whole file". */
export const placeText = (one: Pick<TextFindingView, "surah" | "ayah_from" | "ayah_to">): string =>
  one.surah === null || one.ayah_from === null
    ? q("wholeFile")
    : ayahText(one.surah, one.ayah_from, one.ayah_to ?? one.ayah_from);

/** "A" to "Z", then "AA": a number could be taken for one of the text. */
export const nameOfPlace = (index: number): string =>
  index < 26
    ? String.fromCodePoint(65 + index)
    : nameOfPlace(Math.floor(index / 26) - 1) + nameOfPlace(index % 26);

export interface MarkedText {
  raw: Mark[];
  notes: Mark[];
  /** A place where not that stands what the API says. Then nothing may be answered. */
  isLost: boolean;
}

/** What is marked in one of the texts of a finding. */
export function marksOf(finding: TextFindingView, text: ReceivedText): MarkedText {
  const { places, signs } = finding.details;
  if (finding.kind === "reading") {
    const found: MarkedText = { raw: [], notes: [], isLost: false };
    for (const [index, place] of (places ?? []).entries()) {
      const isNote = place.in === "notes";
      const range: Range | undefined = rangeOf(isNote ? text.notes_raw : text.raw, place);
      if (range) (isNote ? found.notes : found.raw).push({ ...range, name: nameOfPlace(index) });
      else found.isLost = true;
    }
    return found;
  }
  const all = (inText: string): Range[] =>
    finding.kind === "round_brackets" ? roundBrackets(inText) : rangesOf(inText, signs ?? []);
  return { raw: all(text.raw), notes: all(text.notes_raw), isLost: false };
}

/** The sign of the publisher that a joined Ayah has no text of its own. */
export const hasOnlySign = (text: ReceivedText): boolean => text.raw.trim() === "*";

/**
 * Which Ayahs belong together, from an answer for each two neighbours: `links[0]` is about the
 * first and the second text. `textOf` says whose text counts, by the first Ayah of the passage.
 */
export function passagesOf(
  texts: readonly ReceivedText[],
  links: readonly boolean[],
  textOf: (from: number) => number | undefined,
): JoinedPassage[] {
  const passages: JoinedPassage[] = [];
  for (let from = 0; from < texts.length;) {
    let to = from;
    while (links[to] && to + 1 < texts.length) to++;
    if (to > from) {
      const [first, last] = [texts[from]!, texts[to]!];
      const whose = isSame(texts.slice(from, to + 1)) ? undefined : textOf(first.ayah);
      passages.push({
        ayah_from: first.ayah,
        ayah_to: last.ayah_to,
        ...(whose === undefined ? {} : { text_of: whose }),
      });
    }
    from = to + 1;
  }
  return passages;
}

export const isSame = (texts: readonly ReceivedText[]): boolean =>
  texts.every((one) => one.raw === texts[0]!.raw && one.notes_raw === texts[0]!.notes_raw);

/** Those that a question is counted among: all that are alike, or all of its kind. */
export type Among = Omit<Asked, "at" | "finding">;

/** One question in its group. `at` stays the same: answering takes none away. */
export interface Question {
  finding: TextFindingView;
  among: Among;
  at: number;
  total: number;
}

/** What the address of a question says: its place in the group, or the finding itself. */
export interface Asked extends Partial<Group> {
  at?: number;
  finding?: string;
  surah?: number;
}

/** Reads a part of the list. It belongs into a queryFn. */
export type Read = (asked: ListTextFindingsParams) => Promise<PageTextFindingView>;

const readIn = (read: Read, group: Among, offset: number, limit: number) =>
  read({
    kind: group.kind,
    pattern: group.pattern || undefined,
    surah: group.surah,
    offset,
    limit,
  });

/** The first one in the list that is so, from `start` on, and undefined without one. */
async function search(
  read: Read,
  group: Among,
  is: (one: TextFindingView) => boolean,
  start = 0,
): Promise<Question | undefined> {
  for (let offset = start; ; offset += LARGEST_PAGE) {
    const { items, total } = await readIn(read, group, offset, LARGEST_PAGE);
    const at = (items ?? []).findIndex(is);
    if (at >= 0) return { finding: items[at]!, among: group, at: offset + at, total };
    if (!items?.length || offset + items.length >= total) return undefined;
  }
}

/** Those that are alike, or all of the kind where the API cannot be asked for these. */
const amongOf = ({ kind, pattern }: Group): Among =>
  pattern && canAskFor(pattern) ? { kind, pattern } : { kind };

/** The question that an address means. The API has no way to ask for one by its id. */
export async function findQuestion(read: Read, asked: Asked): Promise<Question | null> {
  const { at = 0, finding, ...group } = asked;
  if (finding === undefined) {
    const { items, total } = await readIn(read, group, at, 1);
    return items?.[0] ? { finding: items[0], among: group, at, total } : null;
  }
  const isIt = (one: TextFindingView): boolean => one.id === finding;
  const found = await search(read, group, isIt);
  if (!found) return null;
  const among = amongOf(found.finding);
  const isWhole =
    group.surah === undefined && group.kind === among.kind && group.pattern === among.pattern;
  return isWhole ? found : ((await search(read, among, isIt)) ?? null);
}

/** The next one of the group that nobody has answered: behind this one first, then from the start. */
export async function nextOpen(read: Read, group: Among, at: number): Promise<number | null> {
  const isOpen = (one: TextFindingView): boolean => one.answered_at === null;
  const found = (await search(read, group, isOpen, at + 1)) ?? (await search(read, group, isOpen));
  return found?.at ?? null;
}

/** The first one of the text that nobody has answered, whatever it asks. */
export async function anyOpen(read: Read): Promise<TextFindingView | null> {
  const { items } = await read({ open: "true", offset: 0, limit: 1 });
  return items?.[0] ?? null;
}

/** The address of a question. */
export function questionHref(version: string, asked: Asked): string {
  const params = new URLSearchParams();
  if (asked.kind !== undefined) params.set("kind", asked.kind);
  if (asked.pattern && canAskFor(asked.pattern)) params.set("pattern", asked.pattern);
  if (asked.surah !== undefined) params.set("surah", String(asked.surah));
  if (asked.finding !== undefined) params.set("finding", asked.finding);
  if (asked.at !== undefined) params.set("at", String(asked.at));
  return `/texts/${version}/questions/one?${params.toString()}`;
}

const number = (value: string | null): number | undefined => {
  const n = Number(value ?? NaN);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
};

export function askedIn(search_: string): Asked {
  const params = new URLSearchParams(search_);
  const kind = KINDS.find((one) => one === params.get("kind"));
  const finding = params.get("finding") ?? undefined;
  const pattern = params.get("pattern");
  return {
    kind,
    pattern: pattern && canAskFor(pattern) ? pattern : undefined,
    surah: number(params.get("surah")),
    finding,
    at: finding === undefined ? number(params.get("at")) : undefined,
  };
}

/** An answer in a few words, for lists. */
export const answerText = (finding: TextFindingView): string =>
  finding.answered_at === null || !finding.answer ? "" : q(`answers.${finding.answer.answer}`);
