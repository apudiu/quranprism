import type { JSX } from "@solidjs/web";
import { Show, createSignal, createUniqueId, merge, omit } from "solid-js";

import { whileOpen } from "../../overlay/Dialog";
import { useUi } from "../../provider";
import type { DayTone } from "./Calendar";
import { parseDate, writeDate } from "./date-text";
import { DateBox, fillIn, type DateLimits } from "./DateBox";
import { useInputs } from "./settings";
import type { ControlProps } from "./TypedInput";

/**
 * A date, inside a Field. It is typed, the day first: 5/12/26, 5-12-2026, 5 dec
 * 2026; the button opens a calendar. Values are "2026-12-05", and readDate takes
 * one from the sent form.
 *
 * Two digits of a year mean 1950 to 2049. `min` and `max` refuse a date and say
 * so; they never change what was typed.
 *
 *   <Field name="starts_on" label={…}>{(c) => <DateInput {...c} max={…} />}</Field>
 */
export function DateInput(
  props: ControlProps &
    DateLimits & {
      /** Holidays and days off, marked in the calendar. */
      dayTone?: DayTone;
      /**
       * A birth date: 3/4/40 is in 1940. It ends today unless `max` says
       * otherwise.
       */
      birth?: boolean;
    },
): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();
  const popup = createUniqueId();
  const [isOpen, setOpen] = createSignal(false);
  const [day, setDay] = createSignal<string>();
  let input: HTMLInputElement | undefined;
  const [live] = whileOpen(
    {
      get open() {
        return isOpen();
      },
      onOpenChange: setOpen,
    },
    () => import("./live/calendar"),
  );
  const max = (): string | undefined => props.max ?? (props.birth ? inputs.today : undefined);
  const start = (): string | undefined => day() ?? inputs.today ?? props.max ?? props.min;

  const given = merge(omit(props, "dayTone"), {
    // oxlint-disable-next-line solid/reactivity -- a ref is one for good
    ref: [(el: HTMLInputElement) => (input = el), props.ref],
  });
  return (
    <>
      <DateBox
        {...given}
        isOpen={isOpen()}
        canOpen={start() !== undefined}
        popupId={popup}
        onToggle={() => {
          const how = { birth: props.birth, today: inputs.today };
          setDay(parseDate(input?.value ?? "", ui.locale, how) || undefined);
          setOpen((open) => !open);
        }}
      />
      <Show when={live()} keyed>
        {({ CalendarBox }) => (
          <CalendarBox
            id={popup}
            open={isOpen()}
            onOpenChange={setOpen}
            anchor={() => input?.parentElement ?? undefined}
            from={day()}
            start={start()}
            min={props.min}
            max={max()}
            dayTone={props.dayTone}
            onPick={(picked) => {
              fillIn(input, writeDate(picked, ui.locale));
              setOpen(false);
            }}
          />
        )}
      </Show>
    </>
  );
}
