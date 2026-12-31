import type { JSX } from "@solidjs/web";
import { For, Show, createSignal } from "solid-js";
import { useLocation } from "@solidjs/router";

import { ErrorNotice } from "~/components/ErrorNotice";
import { locale } from "~/lib/i18n";
import { LANGUAGES, LANGUAGE_NAMES, type Language } from "~/lib/i18n/languages";
import { t } from "~/lib/i18n/t";
import { useChooseLanguage } from "~/lib/language";
import { inLanguage, withoutLanguage } from "~/lib/paths";

/**
 * The same page in each language, each in its own words. They are links, for whoever has no script
 * and for a search engine; pressed, they change the page without loading it.
 */
export function LanguageLinks(props: { class?: string; linkClass?: string }): JSX.Element {
  const location = useLocation();
  const choose = useChooseLanguage();
  const [failed, setFailed] = createSignal<{ language: Language; error: unknown }>();
  const press = (e: MouseEvent, language: Language): void => {
    // In a new tab, or a window of its own.
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(language);
  };
  const go = (language: Language): void => {
    setFailed(undefined);
    choose(language).catch((error: unknown) => setFailed({ language, error }));
  };
  return (
    <>
      <ul aria-label={t("shell.language")} class={props.class}>
        <For each={LANGUAGES}>
          {(language) => (
            <li>
              <a
                href={inLanguage(language, withoutLanguage(location.pathname)) + location.search}
                lang={language}
                hreflang={language}
                aria-current={locale() === language ? "true" : undefined}
                class={[props.linkClass, "aria-[current]:font-semibold aria-[current]:text-ink"]}
                onClick={(e) => press(e, language)}
              >
                {LANGUAGE_NAMES[language]}
              </a>
            </li>
          )}
        </For>
      </ul>
      <Show when={failed()}>
        {(it) => (
          <ErrorNotice
            message={t("shell.languageFailed", { language: LANGUAGE_NAMES[it().language] })}
            onRetry={() => go(it().language)}
          />
        )}
      </Show>
    </>
  );
}
