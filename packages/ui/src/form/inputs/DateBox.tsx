import type { JSX } from "@solidjs/web";
import { merge, omit } from "solid-js";

import { monthName, weekdayName } from "../../calendar/names";
import { localDigits } from "../../foundation/digits";
import { CalendarDays } from "../../icons";
import { useUi } from "../../provider";
import { parseDate, readTyped, writeDate, type DateReading } from "./date-text";
import { useInputs } from "./settings";
import { TypedInput, type ControlProps } from "./TypedInput";

export interface DateLimits {
  /** The first and the last day that can be chosen, both included. */
  min?: string;
  max?: string;
}

/** A date as text, with the button that opens a calendar. */
export function DateBox(
  props: ControlProps &
    DateLimits & {
      /** A birth date: two digits of a year are in the past, and so is the date. */
      birth?: boolean;
      /** What is wrong with a day inside the limits. */
      wrong?: (day: string, isUntouched: boolean) => string | undefined;
      isOpen: boolean;
      canOpen: boolean;
      popupId: string;
      onToggle: () => void;
    },
): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();

  const how = (): DateReading => ({ birth: props.birth, today: inputs.today });
  const max = (): string | undefined => props.max ?? (props.birth ? inputs.today : undefined);

  const unread = (typed: string): string => {
    const { text } = inputs;
    const read = readTyped(typed, ui.locale, how());
    const problem = "problem" in read ? read.problem : undefined;
    switch (problem?.kind) {
      case "monthEnds":
        return text.monthEnds(monthName(problem.month, ui.locale), problem.days);
      case "dayFirst":
        return text.dayFirst(localDigits(problem.instead, ui.locale));
      case "weekday":
        return text.otherWeekday(
          writeDate(problem.day, ui.locale),
          weekdayName(problem.day, ui.locale, "long"),
        );
      case "year":
        return text.fourDigitYear;
      default:
        return text.invalidDate;
    }
  };
  const problem = (
    day: string | undefined,
    isUntouched: boolean,
    typed: string,
  ): string | undefined => {
    if (day === "") return undefined;
    if (day === undefined) return unread(typed);
    if (isUntouched) return props.wrong?.(day, true);
    if (props.min && day < props.min)
      return inputs.text.dateTooEarly(writeDate(props.min, ui.locale));
    const last = max();
    if (last && day > last) return inputs.text.dateTooLate(writeDate(last, ui.locale));
    return props.wrong?.(day, false);
  };

  const given = merge(
    omit(props, "min", "max", "birth", "wrong", "isOpen", "canOpen", "popupId", "onToggle"),
    {
      read: (text: string) => parseDate(text, ui.locale, how()),
      write: (day: string) => writeDate(day, ui.locale),
      inWords: (day: string) => inFull(day, ui.locale),
      problem,
      isMedium: true,
      get end() {
        return (
          <button
            type="button"
            title={inputs.text.openCalendar}
            aria-label={inputs.text.openCalendar}
            aria-haspopup="dialog"
            aria-expanded={props.isOpen ? "true" : "false"}
            aria-controls={props.isOpen ? props.popupId : undefined}
            disabled={!props.canOpen || props.disabled === true}
            class="flex w-[44px] shrink-0 items-center justify-center rounded-control text-ink-2 hover:text-ink focus-visible:outline-offset-[-4px] disabled:cursor-default disabled:opacity-50"
            onClick={() => props.onToggle()}
          >
            <CalendarDays />
          </button>
        );
      },
    },
  );
  return <TypedInput {...given} />;
}

/** "5 December 2026" */
const inFull = (day: string, locale: string): string =>
  `${localDigits(String(Number(day.slice(8, 10))), locale)} ${monthName(day.slice(0, 7), locale)}`;

/** Writes a chosen day into the field, as if it had been typed. */
export function fillIn(input: HTMLInputElement | undefined, text: string): void {
  if (!input) return;
  input.value = text;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
}
