import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { createMemo } from "solid-js";

import { Page } from "~/components/Page";
import { SurahList } from "~/components/surahs/SurahList";
import { locale, texts } from "~/lib/i18n";
import { surahs } from "~/lib/surahs";

import type { texts as en } from "./messages.en";

const t = texts<typeof en>("modules/listening/home");

/** What this is, in two sentences, and all of the Quran to choose from. */
export function HomePage(): JSX.Element {
  const list = createMemo(() => surahs(locale()));
  return (
    <Page title={t("title")} description={t("description")} width="wide">
      <p class="max-w-prose text-ink-2">{t("about")}</p>
      <Section title={t("surahs")}>
        <SurahList surahs={list()} />
      </Section>
    </Page>
  );
}
