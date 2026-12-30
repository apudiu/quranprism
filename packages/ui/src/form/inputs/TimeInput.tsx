import type { JSX } from "@solidjs/web";
import { merge } from "solid-js";

import { useUi } from "../../provider";
import { useInputs } from "./settings";
import { isMidnight, parseTime, writeTime } from "./time-text";
import { TypedInput, type ControlProps } from "./TypedInput";

/**
 * A time of day, inside a Field: 9, 930, 9:30 pm and 21:30 are read, and shown
 * as 9:30 pm. readTime takes "21:30" from the sent form.
 *
 *   <Field name="starts_at" label={…}>{(c) => <TimeInput {...c} defaultValue="09:00" />}</Field>
 */
export function TimeInput(props: ControlProps): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();
  return (
    <TypedInput
      {...merge(props, {
        read: parseTime,
        write: (time: string) => writeTime(time, ui.locale),
        problem: (time: string | undefined, _: boolean, typed: string) => {
          if (time !== undefined) return undefined;
          return isMidnight(typed) ? inputs.text.midnight : inputs.text.invalidTime;
        },
      })}
    />
  );
}
