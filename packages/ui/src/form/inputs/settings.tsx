import type { JSX } from "@solidjs/web";
import { createContext, useContext } from "solid-js";

/**
 * The words of the inputs and the calendars. Apart from UiText, so that the
 * pages before signing in do not carry them. What comes as text has the digits of
 * the language; a count comes as a number, and goes through createFormatters.
 */
export interface InputText {
  /** Under a date, a time or a number that cannot be read, with an example. */
  invalidDate: string;
  invalidTime: string;
  invalidNumber: string;
  /** Under "31/2/26": "February 2026" has 28 days. */
  monthEnds: (month: string, days: number) => string;
  /** Under "12/25/2026", with "25/12/2026". */
  dayFirst: (instead: string) => string;
  /** Under "Friday, 5 December 2026", with "5 Dec 2026" and "Saturday". */
  otherWeekday: (day: string, weekday: string) => string;
  /** Under "5/12/226". */
  fourDigitYear: string;
  /** Under "24:00". */
  midnight: string;
  /** Under "1 1/2", with "1.5". */
  writeDecimal: (number: string) => string;
  /** Under one that is outside its limits. They get the limit as it is shown. */
  dateTooEarly: (first: string) => string;
  dateTooLate: (last: string) => string;
  endBeforeStart: string;
  numberTooSmall: (least: string) => string;
  numberTooLarge: (most: string) => string;
  numberStep: (step: string) => string;

  /** The button beside a date, and the box it opens. */
  openCalendar: string;
  previousMonth: string;
  nextMonth: string;
  /** The two lists in the head of the calendar. */
  month: string;
  year: string;
  previousDay: string;
  nextDay: string;
  today: string;

  /** While a list of choices is asked for, when it did not come, and when it is empty. */
  searching: string;
  searchFailed: string;
  noMatches: string;
  /** Read out: "5 choices". */
  matches: (count: number) => string;
  /** Under text that was typed and not chosen. */
  chooseFromList: string;
  /** In the field, when more than one is chosen: "3 selected". */
  selected: (count: number) => string;
  /** Under the list: "3 of 14 selected". */
  selectedOf: (count: number, all: number) => string;
  /** Takes one choice away, or all. */
  clear: string;
  clearAll: string;
  /** The cross at what was typed. */
  clearSearch: string;

  /** In a field for a file, while there is none, and under it when one is needed. */
  chooseOrDrop: string;
  chooseFile: string;
  /** Under a file that cannot be taken, with its size and the largest one. */
  fileTooLarge: (size: string, most: string) => string;
  fileOfOtherKind: string;
  fileEmpty: string;
  removeFile: string;
  uploading: string;

  reason: string;
}

export interface InputSettings {
  text: InputText;
  /**
   * The date today. undefined until it is known; no day is marked then.
   */
  today?: string;
}

const InputContext = createContext<InputSettings>();

/** Goes around everything that uses @qp/ui/form/inputs or @qp/ui/calendar. */
export function InputProvider(props: InputSettings & { children: JSX.Element }): JSX.Element {
  return <InputContext value={props}>{props.children}</InputContext>;
}

export const useInputs = (): InputSettings => useContext(InputContext);
