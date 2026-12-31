import type { TextFindingView, UnclearPlace } from "@qp/api-client";
import type { JSX } from "@solidjs/web";
import { For, createMemo } from "solid-js";

import { stretchOf } from "~/lib/catalog/signs";

import { Raw } from "./Raw";
import { nameOfPlace, q } from "./questions";

const rawOf = (finding: TextFindingView): string => finding.details.texts?.[0]?.raw ?? "";

/** How far the added words go from this bracket; undefined where the place itself is all of it. */
export function extentOf(finding: TextFindingView, place: UnclearPlace): string | undefined {
  const found = stretchOf(rawOf(finding), place, finding.details.places ?? []);
  if (!found) return undefined;
  const { bracket, hasSigns } = found;
  const says =
    place.why === "open_bracket"
      ? bracket
        ? q("extent.openTo", { bracket })
        : q("extent.openEnd")
      : bracket
        ? q("extent.closingFrom", { bracket })
        : q("extent.closingStart");
  return hasSigns ? `${says} ${q("extent.signs")}` : says;
}

/** The text with all that becomes added words, for each of these places where that is more than the place. */
export function Added(props: {
  finding: TextFindingView;
  lang: string;
  /** The places that are answered so. */
  of: (index: number) => boolean;
}): JSX.Element {
  const shown = createMemo(() =>
    (props.finding.details.places ?? []).flatMap((place, index) => {
      const found = props.of(index)
        ? stretchOf(rawOf(props.finding), place, props.finding.details.places ?? [])
        : undefined;
      return found ? [{ id: String(index), from: found.from, to: found.to }] : [];
    }),
  );
  return (
    <For each={shown()} keyed={(one) => one.id}>
      {(one) => (
        <div class="mt-2 border-s-2 border-line ps-3" data-added={one().id}>
          <p class="text-small text-ink-2">
            {q("addedIs", { name: nameOfPlace(Number(one().id)) })}
          </p>
          <Raw text={rawOf(props.finding)} lang={props.lang} marks={[one()]} />
        </div>
      )}
    </For>
  );
}
