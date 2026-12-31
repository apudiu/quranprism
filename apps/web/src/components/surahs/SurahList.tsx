import { OPENS_ROW, localDigits } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { locale } from "~/lib/i18n";
import { linkTo } from "~/lib/pages";
import type { Surah } from "~/lib/surahs";

/**
 * Surahs as one list with lines (docs/DESIGN.md 16): the number, the name with its meaning, and the
 * Arabic name at the end (LOC-6). On a wide screen in two columns, read down. A row opens its
 * Surah, and the Ayah where one was asked for.
 */
export function SurahList(props: { surahs: readonly Surah[]; ayah?: number }): JSX.Element {
  const isLong = (): boolean => props.surahs.length > 10;
  return (
    <ol class={["border-t border-line", { "gap-x-12 lg:columns-2": isLong() }]}>
      <For each={props.surahs} keyed={(surah) => surah.id}>
        {(surah) => {
          const place = (): string =>
            props.ayah === undefined ? `${surah().id}` : `${surah().id}:${props.ayah}`;
          const link = (): string | undefined => linkTo(`/surah/${place().replace(":", "/")}`);
          return (
            <li
              class={[
                "flex break-inside-avoid items-center gap-3 border-b border-line py-2",
                { "row-arrow": link() !== undefined },
              ]}
            >
              <span class="figures min-w-8 shrink-0 text-ink-2">
                {localDigits(place(), locale())}
              </span>
              <span class="min-w-0 grow">
                <Show
                  when={link()}
                  fallback={
                    <bdi class="font-semibold" lang="ar-Latn">
                      {surah().name}
                    </bdi>
                  }
                >
                  {(href) => (
                    <a
                      href={href()}
                      class={[OPENS_ROW, "after:absolute after:inset-0 md:after:content-none"]}
                    >
                      <bdi lang="ar-Latn">{surah().name}</bdi>
                    </a>
                  )}
                </Show>
                <span class="block text-small text-ink-2">{surah().meaning}</span>
              </span>
              <span lang="ar" dir="rtl" class="shrink-0 text-heading leading-normal font-normal">
                {surah().name_arabic}
              </span>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
