import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { ayahText, useAyahs } from "~/lib/catalog/texts";

import { q } from "./questions";

/** The Arabic of one Ayah, or of several together. It is never cut and never changed (CMP-6). */
export function Arabic(props: { surah: number; from: number; to: number }): JSX.Element {
  const ayahs = useAyahs(() => props.surah);
  const shown = createMemo(() =>
    (ayahs.data ?? []).filter((one) => one.number >= props.from && one.number <= props.to),
  );
  return (
    <>
      <For each={shown()} keyed={(one) => one.id}>
        {(one) => (
          <p class="verse" lang="ar" dir="rtl">
            {one().text}
          </p>
        )}
      </For>
      <Show when={ayahs.error}>
        {(error) => (
          <ErrorNotice message={q("arabicFailed")} error={error()} onRetry={ayahs.refetch} />
        )}
      </Show>
    </>
  );
}

/** "2:255" at the head of an Ayah. */
export function AyahHead(props: { surah: number; from: number; to: number }): JSX.Element {
  return (
    <h3 class="font-semibold">
      <bdi>{ayahText(props.surah, props.from, props.to)}</bdi>
    </h3>
  );
}
