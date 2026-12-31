import { guardLeave, onLayer } from "@qp/app/menu";
import { UiProvider, type UiText } from "@qp/ui";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, onSettled } from "solid-js";

import { canRetry, errorText } from "~/lib/errors";
import { locale, regionOf } from "~/lib/i18n";
import { t } from "~/lib/i18n/t";
import { isPlaying } from "~/lib/playing";
import { appTheme } from "~/lib/theme";

/** In the language of the page, which can change under the parts. */
const uiText = (): UiText => ({
  close: t("ui.close"),
  cancel: t("ui.cancel"),
  more: t("ui.more"),
  tryAgain: t("ui.tryAgain"),
  working: t("ui.working"),
  slow: t("ui.slow"),
  loadFailed: t("ui.loadFailed"),
  refreshFailed: t("ui.refreshFailed"),
  partFailed: t("ui.partFailed"),
  reload: t("ui.reload"),
  notices: t("ui.notices"),
  theme: t("ui.theme"),
  themes: { system: t("ui.themeSystem"), light: t("ui.themeLight"), dark: t("ui.themeDark") },
  show: t("ui.show"),
  hide: t("ui.hide"),
  required: t("ui.required"),
  requiredTick: t("ui.requiredTick"),
  requiredChoice: t("ui.requiredChoice"),
  invalid: t("ui.invalid"),
  invalidEmail: t("ui.invalidEmail"),
  noLongerOffered: t("ui.noLongerOffered"),
  problems: (count) => t.plural("ui.problems", count),
  unsaved: t("ui.unsaved"),
  stillSaving: t("ui.stillSaving"),
  readingAgain: t("ui.readingAgain"),
  notReadAgain: t("ui.notReadAgain"),
  gone: t("ui.gone"),
  changedTo: (value) => t("ui.changedTo", { value }),
  changedMeanwhile: t("ui.changedMeanwhile"),
  nothing: t("ui.nothing"),
  quoted: (text) => t("ui.quoted", { text }),
  useThis: t("ui.useThis"),
  showAll: t("ui.showAll"),
  showLess: t("ui.showLess"),
  fieldsChanged: (count) => t.plural("ui.fieldsChanged", count),
  saved: t("ui.saved"),
  discarded: t("ui.discarded"),
  save: t("ui.save"),
  discard: t("ui.discard"),
  leaveTitle: t("ui.leaveTitle"),
  leaveText: t("ui.leaveText"),
  leaveSavingTitle: t("ui.leaveSavingTitle"),
  leaveSavingText: t("ui.leaveSavingText"),
  savingTitle: t("ui.savingTitle"),
  savingText: t("ui.savingText"),
  leave: t("ui.leave"),
  stay: t("ui.stay"),
  typeToConfirm: (value) => t("ui.typeToConfirm", { value }),
  typedWrong: t("ui.typedWrong"),
});

/** Gives the shared parts this app's words, its errors and its router. */
export function AppUi(props: { children: JSX.Element }): JSX.Element {
  const text = createMemo(uiText);
  // The server does not know where somebody is: a time shows once the page is live.
  const [zone, setZone] = createSignal<string>();
  onSettled(() => void setZone(new Intl.DateTimeFormat().resolvedOptions().timeZone));
  return (
    <UiProvider
      appTheme={appTheme}
      text={text()}
      errorText={errorText}
      canRetry={canRetry}
      guardLeave={guardLeave}
      onLayer={onLayer}
      // Whoever only listens never opens a menu, and every page would carry them (LSN-15).
      loadsParts="when used"
      mayReload={() => !isPlaying()}
      zone={zone()}
      locale={regionOf(locale())}
    >
      {props.children}
    </UiProvider>
  );
}
