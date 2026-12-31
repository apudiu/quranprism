import { EmptyState } from "@qp/ui/feedback";
import { useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createMemo } from "solid-js";

import { Page } from "~/components/Page";
import { SearchBox } from "~/components/shell/SearchBox";
import { SurahList } from "~/components/surahs/SurahList";
import { locale, texts } from "~/lib/i18n";
import { firstOf } from "~/lib/paths";
import { findSurahs, surahs } from "~/lib/surahs";

import type { texts as en } from "./messages.en";

const t = texts<typeof en>("modules/listening/search");

/**
 * Finds a Surah by its name, its number or "2:255". A stand-in for the search of the API: that one
 * finds reciters too, and comes in the place of findSurahs.
 */
export function SearchPage(): JSX.Element {
  const [params] = useSearchParams();
  const all = createMemo(() => surahs(locale()));
  const result = createMemo(() => findSurahs(all(), firstOf(params.q)));
  const count = (): number => result().found.length;
  return (
    <Page title={t("title")}>
      <SearchBox class="md:hidden" />
      {/* Read out when it changes: the focus is still in the field. */}
      <p role="status" class="mt-4 mb-2 text-small text-ink-2">
        {t.plural("found", count())}
      </p>
      <Show when={count() > 0} fallback={<EmptyState text={t("nothing")} />}>
        <SurahList surahs={result().found} ayah={result().ayah} />
      </Show>
    </Page>
  );
}
