import type { AboutFile, ReceivedText, TextFindingView } from "@qp/api-client";
import { Note } from "@qp/ui/feedback";
import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { signText } from "~/lib/catalog/marks";
import { ayahText, useSegments, type Segment } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { Arabic, AyahHead } from "./Ayahs";
import { Raw, unseenName } from "./Raw";
import { isSame, marksOf, q } from "./questions";
import { words } from "./questions.en";

/** How many Ayahs before and behind are shown. */
const AROUND = 2;

/** Whether everything that is asked about can be shown at its place. */
export const isLost = (finding: TextFindingView): boolean =>
  finding.kind === "reading" &&
  (finding.details.texts ?? []).slice(0, 1).some((text) => marksOf(finding, text).isLost);

/** What a question is about: the Arabic, the text as it was received with its places marked, its notes. */
export function Finding(props: {
  finding: TextFindingView;
  /** Of the Edition. */
  lang: string;
}): JSX.Element {
  const texts = createMemo(() =>
    (props.finding.details.texts ?? []).map((one, n) => ({ ...one, id: String(n) })),
  );
  return (
    <>
      <Facts finding={props.finding} />
      <Show when={isLost(props.finding)}>
        <Note tone="danger" role="alert" class="mt-4">
          {q("cannotShow")}
        </Note>
      </Show>
      <For each={texts()} keyed={(one) => one.id}>
        {(text) => (
          <div class="mt-4 border-t border-line pt-4" data-text={`${text().surah}:${text().ayah}`}>
            <AyahHead surah={text().surah} from={text().ayah} to={text().ayah_to} />
            <Arabic surah={text().surah} from={text().ayah} to={text().ayah_to} />
            <Received finding={props.finding} text={text()} lang={props.lang} />
          </div>
        )}
      </For>
    </>
  );
}

function Received(props: {
  finding: TextFindingView;
  text: ReceivedText;
  lang: string;
}): JSX.Element {
  const marks = createMemo(() => marksOf(props.finding, props.text));
  return (
    <>
      <p class="mt-2 text-small text-ink-2">{q("received")}</p>
      <Raw text={props.text.raw} lang={props.lang} marks={marks().raw} />
      <Show when={props.text.notes_raw}>
        {(notes) => (
          <>
            <p class="mt-4 text-small text-ink-2">{q("notes")}</p>
            <Raw text={notes()} lang={props.lang} marks={marks().notes} />
          </>
        )}
      </Show>
    </>
  );
}

const says = (about: AboutFile): string[] =>
  [about.id, about.title, about.language, about.version, about.released, about.url].filter(
    (one): one is string => Boolean(one),
  );

const found = (table: Record<string, string>, key: string): string =>
  Object.hasOwn(table, key) ? table[key]! : key;

/** What the program found, in words. It says what is so, and never what to answer. */
function Facts(props: { finding: TextFindingView }): JSX.Element {
  const details = (): TextFindingView["details"] => props.finding.details;
  const lines = createMemo((): string[] => {
    const { kind } = props.finding;
    const { why, expected, offset, count, signs, texts, places } = details();
    return [
      ...(kind === "language" ? (why ?? []).map((one) => found(words.whyLanguage, one)) : []),
      ...(kind === "language" && expected ? [q("expectedLanguage", { language: expected })] : []),
      ...(kind === "identity" && expected ? [q("expectedText", { name: expected })] : []),
      ...(kind === "joined"
        ? [
            ...(why ?? []).map((one) => found(words.whyJoined, one)),
            isSame(texts ?? []) ? q("isSame") : q("notSame"),
          ]
        : []),
      ...(kind === "script" ? (why ?? []).map((one) => found(words.whyScript, one)) : []),
      ...(kind === "shifted" && offset ? [offset > 0 ? q("ahead") : q("behind")] : []),
      ...(kind === "characters" || kind === "markup"
        ? (signs ?? []).map((sign) =>
            q("foundTimes", {
              sign: unseenName(sign),
              count: format.number(timesIn(texts ?? [], sign)),
            }),
          )
        : []),
      ...(kind === "round_brackets"
        ? [q("covers", { count: format.number(count ?? 0) }), q("roundOnlyShown")]
        : []),
      ...((places ?? []).some((one) => one.why === "other_number") ? [q("otherNumberCare")] : []),
    ];
  });
  return (
    <>
      <For each={lines()}>
        {(line) => (
          <p class="mt-2 max-w-prose text-ink-2">
            <bdi>{line}</bdi>
          </p>
        )}
      </For>
      <Show when={details().about}>
        {(about) => (
          <div class="mt-2">
            <p class="text-small text-ink-2">{q("saysOfItself")}</p>
            <ul class="list-disc ps-5">
              <For each={says(about())}>
                {(one) => (
                  <li>
                    <bdi>{one}</bdi>
                  </li>
                )}
              </For>
            </ul>
          </div>
        )}
      </Show>
      <Show when={details().others?.length}>
        <div class="mt-2">
          <p class="text-small text-ink-2">
            {props.finding.kind === "version" ? q("otherVersions") : q("otherEditions")}
          </p>
          <ul class="list-disc ps-5">
            <For each={details().others}>
              {(name) => (
                <li>
                  <bdi>{name}</bdi>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <Show when={details().earlier}>
        {(answer) => (
          <p class="mt-2 max-w-prose text-ink-2">
            {q("earlier", { answer: found(words.answers, answer()) })}
          </p>
        )}
      </Show>
    </>
  );
}

/** How often a sign stands in the texts that are shown. */
function timesIn(texts: readonly ReceivedText[], sign: string): number {
  const what = signText(sign);
  if (!what) return 0;
  return texts.reduce(
    (sum, one) => sum + one.raw.split(what).length + one.notes_raw.split(what).length - 2,
    0,
  );
}

/** The Ayahs beside it: a text at the wrong place is often seen only there. */
export function Around(props: {
  version: string;
  finding: TextFindingView;
  lang: string;
}): JSX.Element {
  const surah = (): number | undefined => props.finding.surah ?? undefined;
  const text = useSegments(() => props.version, surah);
  const beside = createMemo((): Segment[] => {
    const { ayah_from: from, ayah_to: to } = props.finding;
    if (from === null) return [];
    const all = text.data?.items ?? [];
    const shown = props.finding.details.texts ?? [];
    return [
      ...all.filter((one) => one.ayah_to < from).slice(-AROUND),
      // A stretch is asked about by its first two Ayahs: the others are here.
      ...all.filter(
        (one) =>
          one.ayah_from >= from &&
          one.ayah_to <= (to ?? from) &&
          !shown.some((seen) => seen.surah === one.surah && seen.ayah === one.ayah_from),
      ),
      ...all.filter((one) => one.ayah_from > (to ?? from)).slice(0, AROUND),
    ];
  });
  return (
    <Show when={surah()}>
      <Section title={q("around")}>
        <Show when={text.data && beside().length === 0}>
          <p class="text-ink-2">{q("aroundNone")}</p>
        </Show>
        <For each={beside()} keyed={(one) => one.id}>
          {(one) => (
            <div
              class="border-t border-line py-4"
              data-beside={ayahText(one().surah, one().ayah_from)}
            >
              <AyahHead surah={one().surah} from={one().ayah_from} to={one().ayah_to} />
              <Arabic surah={one().surah} from={one().ayah_from} to={one().ayah_to} />
              <Raw text={one().raw} lang={props.lang} />
            </div>
          )}
        </For>
      </Section>
    </Show>
  );
}
