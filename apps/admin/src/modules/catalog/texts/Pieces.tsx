import type { TextRun } from "@qp/api-client";
import { Note } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import { CONTROL } from "@qp/ui/form";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, createUniqueId } from "solid-js";

import { isUnseen, markRun, placeInText, type RunKind } from "~/lib/catalog/marks";
import { written } from "~/lib/catalog/texts";

import { Exact } from "./Raw";
import { q } from "./questions";

const KINDS: readonly RunKind[] = ["added", "note", "label", "text"];

/** What mostly leads to a note or is one: it should not be read aloud by oversight. */
const SIGNS = /[[(（［{]?[\p{N}*†‡§¶※][^\p{L}\s]*|[[\]{}［］]/gu;

/**
 * A text that is divided by hand, where no choice says it right. The text itself cannot be typed
 * into: the pieces are cut out of it, and in a row they are always the whole of it.
 */
export function Pieces(props: {
  /** The form sends the pieces under this name. */
  name: string;
  text: string;
  lang: string;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- each question has a form of its own
  const [runs, setRuns] = createSignal<TextRun[]>([{ k: "text", s: props.text }]);
  const [isEmpty, setEmpty] = createSignal(false);
  const id = createUniqueId();
  let box: HTMLTextAreaElement | undefined;
  const pieces = createMemo(() => runs().map((run, n) => ({ ...run, id: String(n) })));
  const signs = createMemo(() =>
    runs().flatMap((run) => (run.k === "text" ? (run.s.match(SIGNS) ?? []) : [])),
  );
  const mark = (kind: RunKind): void => {
    if (!box) return;
    const from = placeInText(props.text, box.selectionStart);
    const to = placeInText(props.text, box.selectionEnd);
    setEmpty(from >= to);
    if (from < to) setRuns((now) => markRun(now, from, to, kind));
    box.focus();
  };
  return (
    <div class="grid gap-4">
      <div>
        <label for={id} class="block text-small font-medium text-ink-2">
          {q("textToDivide")}
        </label>
        <textarea
          {...written(props.lang)}
          id={id}
          ref={(el) => {
            box = el;
          }}
          readonly
          autocomplete="off"
          rows={5}
          class={[CONTROL, "meaning"]}
          aria-describedby={`${id}-hint`}
          value={props.text}
        />
        <p id={`${id}-hint`} class="mt-1 text-small text-ink-3">
          {q("byHandHint")}
        </p>
      </div>
      <div role="group" aria-labelledby={`${id}-is`}>
        <p id={`${id}-is`} class="text-small text-ink-2">
          {q("thisIs")}
        </p>
        <div class="mt-1 flex flex-wrap gap-2">
          <For each={KINDS}>
            {(kind) => (
              <Button size="small" onClick={() => mark(kind)}>
                {q(`kindsOf.${kind}`)}
              </Button>
            )}
          </For>
        </div>
        <p role="alert" class="mt-1 text-small text-danger empty:hidden">
          {isEmpty() ? q("nothingChosen") : ""}
        </p>
      </div>
      <div>
        <p class="text-small text-ink-2">{q("pieces")}</p>
        <ol data-pieces="" class="mt-1 border-t border-line">
          <For each={pieces()} keyed={(one) => one.id}>
            {(piece) => (
              <li class="border-b border-line py-2">
                <span class="block text-small text-ink-2">{q(`kindsOf.${piece().k}`)}</span>
                <span {...written(props.lang)} class="meaning block whitespace-pre-wrap">
                  <Exact text={piece().s} hasBlanks={isOnlyBlank(piece().s)} />
                </span>
              </li>
            )}
          </For>
        </ol>
      </div>
      <Show when={signs().length > 0}>
        <Note tone="attn">
          <bdi>{q("stillText", { signs: signs().join(" ") })}</bdi>
        </Note>
      </Show>
      <input type="hidden" name={props.name} value={JSON.stringify(runs())} autocomplete="off" />
    </div>
  );
}

const isOnlyBlank = (text: string): boolean =>
  [...text].every((letter) => letter === " " || isUnseen(letter));
