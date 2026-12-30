import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo, createSignal, createUniqueId, untrack } from "solid-js";

import { Field, useForm, type FieldControl } from "../../form";
import { whileOpen } from "../../overlay/Dialog";
import { useUi } from "../../provider";
import type { DayTone } from "./Calendar";
import { parseDate, writeDate } from "./date-text";
import { DateBox, fillIn, type DateLimits } from "./DateBox";
import { useInputs } from "./settings";

export interface RangeEnd {
  name: string;
  label: string;
  hint?: string;
  required?: boolean;
  defaultValue?: string | null;
}

/**
 * A first and a last day: two Fields of its own, side by side, and one calendar
 * for both. Goes straight into a Form, not into a Field. The last day belongs to
 * it, and may be the first.
 */
export function DateRangeInput(
  props: DateLimits & {
    from: RangeEnd;
    to: RangeEnd;
    dayTone?: DayTone;
    disabled?: boolean;
    /** Each time one changes: "" for an empty one, undefined for one that cannot be read. */
    onRead?: (from: string | undefined, to: string | undefined) => void;
    class?: string;
  },
): JSX.Element {
  const ui = useUi();
  const form = useForm();
  const inputs = useInputs();
  const popup = createUniqueId();
  /** Which of the two the calendar asks for now. */
  const [asks, setAsks] = createSignal<"from" | "to" | null>(null);
  let fromInput: HTMLInputElement | undefined;
  let toInput: HTMLInputElement | undefined;
  /** What stands in a field; the form says when that may be something else. */
  const dayIn = (input: () => HTMLInputElement | undefined) =>
    createMemo(() => {
      form.version();
      return parseDate(input()?.value ?? "", ui.locale);
    });
  const from = dayIn(() => fromInput);
  const to = dayIn(() => toInput);
  /** The field whose button opened it. */
  let opener: "from" | "to" = "from";
  /** The first day was chosen since it opened: until then it is the person's, and stays. */
  let choseFirst = false;

  const [live] = whileOpen(
    {
      get open() {
        return asks() !== null;
      },
      onOpenChange: (open) => {
        if (!open) setAsks(null);
      },
    },
    () => import("./live/calendar"),
  );

  createEffect(
    () => [from(), to()] as const,
    (days, before) => {
      if (before || days.some((day) => day !== "")) untrack(() => props.onRead?.(...days));
    },
  );

  const isShown = (input: HTMLInputElement | undefined, day: string | null | undefined): boolean =>
    input?.value === writeDate(day, ui.locale);
  const write = (input: HTMLInputElement | undefined, day: string): void =>
    fillIn(input, writeDate(day, ui.locale));
  const pick = (day: string): void => {
    const first = parseDate(fromInput?.value ?? "", ui.locale);
    if (asks() === "from" || (choseFirst && first && day < first)) {
      write(fromInput, day);
      choseFirst = true;
      // A last day before the new first one is no answer any more.
      const last = parseDate(toInput?.value ?? "", ui.locale);
      if (last && last < day) write(toInput, "");
      setAsks("to");
      return;
    }
    write(toInput, day);
    setAsks(first ? null : "from");
  };

  const start = (): string | undefined =>
    (asks() === "to" ? to() || from() : from() || to()) || (inputs.today ?? props.max ?? props.min);

  const box = (end: "from" | "to") => (control: FieldControl) => (
    <DateBox
      {...control}
      ref={(el: HTMLInputElement) => {
        if (end === "from") fromInput = el;
        else toInput = el;
      }}
      defaultValue={props[end].defaultValue}
      min={props.min}
      max={props.max}
      disabled={props.disabled}
      wrong={(day, isUntouched) => {
        const first = from();
        if (end === "from" || !first || day >= first) return undefined;
        // A record that came like that is not held against who did not touch it.
        const isAsLoaded = isUntouched && isShown(fromInput, props.from.defaultValue);
        return isAsLoaded ? undefined : inputs.text.endBeforeStart;
      }}
      isOpen={asks() !== null && opener === end}
      canOpen={start() !== undefined}
      popupId={popup}
      onToggle={() => {
        opener = end;
        choseFirst = false;
        setAsks((now) => (now === null ? end : null));
      }}
    />
  );
  const field = (end: "from" | "to"): JSX.Element => (
    <Field
      name={props[end].name}
      label={props[end].label}
      hint={props[end].hint}
      required={props[end].required}
      disabled={props.disabled}
    >
      {box(end)}
    </Field>
  );

  return (
    <div class={["grid gap-x-6 gap-y-4 [--answer:none] md:grid-cols-2", props.class]}>
      {field("from")}
      {field("to")}
      <Show when={live()} keyed>
        {({ CalendarBox }) => (
          <CalendarBox
            id={popup}
            open={asks() !== null}
            onOpenChange={(open) => {
              if (!open) setAsks(null);
            }}
            anchor={() => (opener === "from" ? fromInput : toInput)?.parentElement ?? undefined}
            question={asks() === "to" ? props.to.label : props.from.label}
            from={from() || undefined}
            to={to() || undefined}
            start={start()}
            min={props.min}
            max={props.max}
            dayTone={props.dayTone}
            onPick={pick}
          />
        )}
      </Show>
    </div>
  );
}
