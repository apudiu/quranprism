import { guardLeave, onLayer } from "@qp/app/menu";
import { UiProvider, type UiText } from "@qp/ui";
import { InputProvider, type InputText } from "@qp/ui/form/inputs";
import type { JSX } from "@solidjs/web";

import { canRetry, errorText } from "~/lib/errors";
import { LOCALE, format, t } from "~/lib/i18n";
import { appTheme } from "~/lib/theme";

const text: UiText = {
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
  problems: (count) => t("ui.problems", { count: format.number(count) }),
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
  fieldsChanged: (count) => t("ui.fieldsChanged", { count: format.number(count) }),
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
};

/** What the inputs and the calendars say. */
const inputText: InputText = {
  invalidDate: t("inputs.invalidDate"),
  invalidTime: t("inputs.invalidTime"),
  invalidNumber: t("inputs.invalidNumber"),
  monthEnds: (ending, days) => t("inputs.monthEnds", { month: ending, days: format.number(days) }),
  dayFirst: (date) => t("inputs.dayFirst", { date }),
  otherWeekday: (day, weekday) => t("inputs.otherWeekday", { day, weekday }),
  fourDigitYear: t("inputs.fourDigitYear"),
  midnight: t("inputs.midnight"),
  writeDecimal: (number) => t("inputs.writeDecimal", { number }),
  dateTooEarly: (day) => t("inputs.dateTooEarly", { day }),
  dateTooLate: (day) => t("inputs.dateTooLate", { day }),
  endBeforeStart: t("inputs.endBeforeStart"),
  numberTooSmall: (number) => t("inputs.numberTooSmall", { number }),
  numberTooLarge: (number) => t("inputs.numberTooLarge", { number }),
  numberStep: (step) => (step === "1" ? t("inputs.numberWhole") : t("inputs.numberStep", { step })),
  openCalendar: t("inputs.openCalendar"),
  previousMonth: t("inputs.previousMonth"),
  nextMonth: t("inputs.nextMonth"),
  month: t("inputs.month"),
  year: t("inputs.year"),
  previousDay: t("inputs.previousDay"),
  nextDay: t("inputs.nextDay"),
  today: t("inputs.today"),
  searching: t("inputs.searching"),
  searchFailed: t("inputs.searchFailed"),
  noMatches: t("inputs.noMatches"),
  matches: (count) => t("inputs.matches", { count: format.number(count) }),
  chooseFromList: t("inputs.chooseFromList"),
  selected: (count) => t("inputs.selected", { count: format.number(count) }),
  selectedOf: (count, all) =>
    t("inputs.selectedOf", { count: format.number(count), all: format.number(all) }),
  clear: t("inputs.clear"),
  clearAll: t("inputs.clearAll"),
  clearSearch: t("inputs.clearSearch"),
  chooseOrDrop: t("inputs.chooseOrDrop"),
  chooseFile: t("inputs.chooseFile"),
  fileTooLarge: (size, most) => t("inputs.fileTooLarge", { size, most }),
  fileOfOtherKind: t("inputs.fileOfOtherKind"),
  fileEmpty: t("inputs.fileEmpty"),
  removeFile: t("inputs.removeFile"),
  uploading: t("inputs.uploading"),
  reason: t("inputs.reason"),
};

/** Staff are in several countries, and nothing here belongs to one place: each has their own clock. */
const zoneHere = new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The date where the person is, as the API writes one. */
const todayHere = (): string => new Intl.DateTimeFormat("sv-SE").format(new Date());

/** Gives the shared parts this app's words, its errors and its router. */
export function AppUi(props: {
  /** Another language than the app's: it decides the direction and the figures. */
  locale?: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <UiProvider
      appTheme={appTheme}
      text={text}
      errorText={errorText}
      canRetry={canRetry}
      guardLeave={guardLeave}
      onLayer={onLayer}
      zone={zoneHere}
      locale={props.locale ?? LOCALE}
    >
      <InputProvider text={inputText} today={todayHere()}>
        {props.children}
      </InputProvider>
    </UiProvider>
  );
}
