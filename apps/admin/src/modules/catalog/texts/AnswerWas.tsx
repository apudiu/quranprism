import type { TextFindingView } from "@qp/api-client";
import { Note } from "@qp/ui/feedback";
import { DateText } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { ayahText, written } from "~/lib/catalog/texts";

import { Exact } from "./Raw";
import { answerText, nameOfPlace, q } from "./questions";
import { words } from "./questions.en";

const isChoice = (value: string): value is keyof typeof words.choices =>
  Object.hasOwn(words.choices, value);

/** What somebody answered, with all of its parts, and why. */
export function AnswerWas(props: { finding: TextFindingView; lang: string }): JSX.Element {
  const parts = createMemo((): string[] => {
    const { answer, details, surah } = props.finding;
    const places = (details.places ?? [])
      .map((place, n) => ({ place, name: nameOfPlace(n) }))
      .filter(({ place }) => !answer.runs?.length || place.in === "notes");
    return [
      ...(answer.choices ?? []).map((choice, n) => {
        const one = places[n];
        const isNote = one?.place.in === "notes" && (choice === "note" || choice === "text");
        const said = isNote
          ? q(`inNotes.${choice}.text`)
          : isChoice(choice)
            ? q(`choices.${choice}.text`)
            : choice;
        return q("placeIs", { name: one?.name ?? "", what: said });
      }),
      ...(answer.passages ?? []).map((one) => {
        const ayahs = ayahText(surah ?? 0, one.ayah_from, one.ayah_to);
        return one.text_of
          ? `${ayahs}: ${q("textOf", { ayah: ayahText(surah ?? 0, one.text_of) })}`
          : ayahs;
      }),
    ];
  });
  return (
    <Note tone="success" wide>
      <p class="font-semibold">{q("wasAnswered", { answer: answerText(props.finding) })}</p>
      <For each={parts()}>
        {(part) => (
          <p>
            <bdi>{part}</bdi>
          </p>
        )}
      </For>
      <Show when={props.finding.answer.runs?.length}>
        <ol>
          <For each={props.finding.answer.runs}>
            {(run) => (
              <li>
                <span class="text-small text-ink-2">{q(`kindsOf.${run.k}`)}</span>{" "}
                <span {...written(props.lang)} class="meaning block whitespace-pre-wrap">
                  <Exact text={run.s} />
                </span>
              </li>
            )}
          </For>
        </ol>
      </Show>
      <p class="mt-2 whitespace-pre-wrap">
        <bdi>{q("because", { reason: props.finding.reason })}</bdi>
      </p>
      <p class="text-small text-ink-2">
        <DateText value={props.finding.answered_at} />{" "}
        <Show when={props.finding.answered_by_name}>
          {(name) => <bdi>{q("by", { name: name() })}</bdi>}
        </Show>
      </p>
    </Note>
  );
}
