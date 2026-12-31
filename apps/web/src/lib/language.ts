import { updateMe } from "@qp/api-client";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, untrack } from "solid-js";

import { useMe } from "~/lib/account";
import { locale, showLanguage } from "~/lib/i18n";
import { LANGUAGES, chosenLanguage, keepLanguage, type Language } from "~/lib/i18n/languages";
import { inLanguage, languageOf, withoutLanguage } from "~/lib/paths";

/** Goes to the address of this page in a language, which is what the page shows already. */
function useAddressIn(): (language: Language) => void {
  const location = useLocation();
  const navigate = useNavigate();
  return (language) => {
    const { pathname, search, hash } = untrack(() => ({ ...location }));
    // Not one more step back: that would lead to the same page.
    navigate(inLanguage(language, withoutLanguage(pathname)) + search + hash, {
      replace: true,
      scroll: false,
    });
  };
}

/** Counts what was asked for, wherever on the page. Only the browser writes it. */
let asked = 0;

/**
 * Shows the same page in another language, without loading it anew: something may be playing. Says
 * whether it does, or another one was asked for meanwhile. It rejects when the texts did not come,
 * and then nothing has changed.
 */
function useShowIn(): (language: Language) => Promise<boolean> {
  const goTo = useAddressIn();
  return async (language) => {
    const mine = ++asked;
    let isWanted = false;
    await showLanguage(language, () => {
      isWanted = mine === asked;
      if (isWanted) goTo(language);
      return isWanted;
    });
    return isWanted;
  };
}

/** Somebody chooses: remembered on the device, and with the account of whoever has one (LOC-4). */
export function useChooseLanguage(): (language: Language) => Promise<void> {
  const show = useShowIn();
  const me = useMe();
  return async (language) => {
    if (!(await show(language))) return;
    keepLanguage(language);
    // Nobody waits for this, and it is not worth a word when it fails: this device knows it. So it
    // is no useApiMutation, which every page would carry for it.
    if (untrack(() => me.data)) void updateMe({ ui_language: language }).catch(() => undefined);
  };
}

/** Keeps the language of the page with what else says one. Once, in the frame. */
export function useLanguageInStep(): void {
  const location = useLocation();
  const goTo = useAddressIn();
  const show = useShowIn();
  const me = useMe();
  // Back can lead to an address from before the last choice. What was chosen stays.
  createEffect(
    () => languageOf(location.pathname),
    (language) => {
      const shown = untrack(locale);
      if (language !== undefined && language !== shown) goTo(shown);
    },
  );
  // A new device takes the language of the account, unless one was chosen on it before.
  createEffect(
    () => me.data?.ui_language,
    (kept) => {
      const language = LANGUAGES.find((one) => one === kept);
      if (!language || chosenLanguage() !== null) return;
      keepLanguage(language);
      if (language !== untrack(locale)) void show(language).catch(() => undefined);
    },
  );
}
