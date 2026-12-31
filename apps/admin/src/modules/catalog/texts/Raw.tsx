import { createTranslator } from "@qp/ui";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { cutAt, unseenIn, type Range } from "~/lib/catalog/marks";
import { written } from "~/lib/catalog/texts";

import { words } from "./raw.en";

const w = createTranslator(words);

export interface Mark extends Range {
  /** The letter that the question below calls it by. */
  name?: string;
}

/** "no-break blank", or "U+E000" for what has no name here. */
export const unseenName = (code: string): string =>
  Object.hasOwn(words.unseen, code) ? words.unseen[code as keyof typeof words.unseen] : code;

/** Ours, in the middle of a text that is not. It is not copied with the text. */
export function Tag(props: { children: JSX.Element }): JSX.Element {
  return (
    <span
      data-tag=""
      lang="en"
      dir="ltr"
      class="mx-1 inline-block rounded-cell bg-sunken px-1 text-micro text-ink-2 select-none"
    >
      {props.children}
    </span>
  );
}

/** A text to the last letter, with the name of each one that nobody sees beside it. */
export function Exact(props: { text: string; hasBlanks?: boolean }): JSX.Element {
  const parts = createMemo(() =>
    unseenIn(props.text, props.hasBlanks).map((one, n) => ({ ...one, id: String(n) })),
  );
  return (
    <For each={parts()} keyed={(one) => one.id}>
      {(one) => (
        <>
          <Show when={one().code}>{(code) => <Tag>{unseenName(code())}</Tag>}</Show>
          {one().text}
        </>
      )}
    </For>
  );
}

/**
 * What a publisher wrote, as it was received. Nothing here changes, cuts or cleans it: whoever
 * takes the tags out has the text again, to the last letter. HTML in it is text like any other.
 */
export function Raw(props: {
  text: string;
  /** Of the Edition. */
  lang: string;
  marks?: readonly Mark[];
}): JSX.Element {
  const pieces = createMemo(() =>
    cutAt(props.text, props.marks ?? []).map((one, n) => ({ ...one, id: String(n) })),
  );
  const nameOf = (index: number, piece: { text: string }, at: number): string | undefined => {
    const mark = props.marks?.[index];
    if (!mark?.name) return undefined;
    // A place that others cut into pieces has its name at the first one only.
    const isFirst = !pieces()
      .slice(0, at)
      .some((one) => one.of.includes(index));
    return isFirst || piece.text === "" ? mark.name : undefined;
  };
  return (
    <p {...written(props.lang)} data-raw="" class="meaning whitespace-pre-wrap">
      <For each={pieces()} keyed={(one) => one.id}>
        {(piece) => (
          <Show when={piece().of.length > 0} fallback={piece().text}>
            <mark class="bg-attn-soft text-ink underline decoration-2 underline-offset-4">
              <For each={piece().of}>
                {(index) => (
                  <Show when={nameOf(index, piece(), Number(piece().id))}>
                    {(name) => <Tag>{w("place", { name: name() })}</Tag>}
                  </Show>
                )}
              </For>
              <Show when={piece().text === "" && !props.marks?.[piece().of[0]!]?.name}>
                <Tag>{w("here")}</Tag>
              </Show>
              <Exact text={piece().text} />
            </mark>
          </Show>
        )}
      </For>
    </p>
  );
}
