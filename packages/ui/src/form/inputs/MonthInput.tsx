import type { JSX } from "@solidjs/web";

import { addMonths } from "../../calendar/days";
import { monthName } from "../../calendar/names";
import { Stepper } from "../../calendar/Stepper";
import { useUi } from "../../provider";
import { useInputs } from "./settings";

/**
 * Which month a page shows: the one before, its name, the one after. Not for a
 * form: the month belongs in the page's address.
 */
export function MonthInput(props: {
  /** What the month is of, to a screen reader. */
  label: string;
  /** "2026-12" */
  value: string;
  onChange: (month: string) => void;
  min?: string;
  max?: string;
}): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();
  const go = (count: number) => () => props.onChange(addMonths(props.value, count));
  return (
    <Stepper
      label={props.label}
      text={monthName(props.value, ui.locale)}
      previous={inputs.text.previousMonth}
      next={inputs.text.nextMonth}
      isFirst={!!props.min && props.value <= props.min}
      isLast={!!props.max && props.value >= props.max}
      onPrevious={go(-1)}
      onNext={go(1)}
    />
  );
}
