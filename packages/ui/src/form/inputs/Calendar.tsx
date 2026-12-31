import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, flush, onSettled, untrack } from "solid-js";

import {
  addMonths,
  clampDay,
  dateOf,
  isDay,
  monthOf,
  monthsBetween,
  moveMonths,
  weeksOf,
} from "../../calendar/days";
import { dayForKey } from "../../calendar/keys";
import { fullDay, monthName, monthNames, weekdayHead, weekdayName } from "../../calendar/names";
import { Stepper } from "../../calendar/Stepper";
import { Button } from "../../foundation/Button";
import { localDigits } from "../../foundation/digits";
import { ChevronDown } from "../../icons";
import { useUi } from "../../provider";
import { useInputs } from "./settings";

export interface CalendarProps {
  /** The day that is chosen, or the first and the last. */
  from?: string;
  to?: string;
  /** Where to open when nothing is chosen. */
  start: string;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
}

/** Without the look of the browser: Safari on an iPhone makes a grey box of it. */
const HEAD =
  "min-h-11 min-w-0 cursor-pointer appearance-none rounded-control bg-transparent ps-1.5 pe-5 font-semibold hover:bg-sunken md:min-h-9";

/** A list of the browser, with our arrow at its end. */
function Head(props: { children: JSX.Element }): JSX.Element {
  return (
    <span class="relative flex min-w-0">
      {props.children}
      <ChevronDown class="pointer-events-none absolute inset-y-0 end-0.5 my-auto size-4 text-ink-2" />
    </span>
  );
}

/**
 * One month to choose a day from, in the box beside a date. Not Kobalte's: that
 * takes the first day of the week from the language (Monday for British
 * English), and today from the clock of the device.
 */
export function Calendar(props: CalendarProps): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();
  // Where the keyboard is. It opens on the chosen day; what is chosen later does not move it.
  const [at, setAt] = createSignal(untrack(() => clampDay(props.start, props.min, props.max)));
  const month = createMemo(() => monthOf(at()));
  const year = createMemo(() => Number(month().slice(0, 4)));
  const weeks = createMemo(() => weeksOf(month()));
  let box: HTMLDivElement | undefined;
  let grid: HTMLDivElement | undefined;

  const isAllowed = (day: string): boolean =>
    (!props.min || day >= props.min) && (!props.max || day <= props.max);
  const focusDay = (options?: FocusOptions): void =>
    grid?.querySelector<HTMLElement>("[role=gridcell][tabindex='0']")?.focus(options);
  const go = (day: string): void => {
    setAt(clampDay(day, props.min, props.max));
    flush();
    focusDay();
  };
  onSettled(() => {
    // The popup is not in its place yet, and the page would jump to where it is.
    focusDay({ preventScroll: true });
    // A sheet then looks for where to begin: here, before the lists, and it is passed on to the
    // day. Not in the markup, where the browser looks for it too and complains.
    box?.setAttribute("autofocus", "");
  });

  const goToMonth = (to: string): void => {
    setAt((day) =>
      clampDay(moveMonths(day, monthsBetween(monthOf(day), to)), props.min, props.max),
    );
  };
  const isMonthAllowed = (to: string): boolean =>
    (!props.min || to >= monthOf(props.min)) && (!props.max || to <= monthOf(props.max));
  /** All that the limits allow; without them, a life before the start and ten years after it. */
  const years = createMemo((): number[] => {
    const start = Number(props.start.slice(0, 4));
    const first = Math.min(year(), props.min ? Number(props.min.slice(0, 4)) : start - 100);
    const last = Math.max(year(), props.max ? Number(props.max.slice(0, 4)) : start + 10);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });

  const isEnd = (day: string): boolean => day === props.from || day === props.to;
  const isBetween = (day: string): boolean =>
    !!props.from && !!props.to && day > props.from && day < props.to;
  const nameOf = (day: string): string =>
    [fullDay(day, ui.locale), day === inputs.today ? inputs.text.today : undefined]
      .filter(Boolean)
      .join(", ");

  return (
    <div
      ref={box}
      tabindex="-1"
      class="outline-none md:w-70"
      onFocus={(e) => {
        if (e.target === e.currentTarget) focusDay({ preventScroll: true });
      }}
    >
      <Stepper
        text={monthName(month(), ui.locale)}
        previous={inputs.text.previousMonth}
        next={inputs.text.nextMonth}
        isFirst={!!props.min && month() <= monthOf(props.min)}
        isLast={!!props.max && month() >= monthOf(props.max)}
        onPrevious={() => goToMonth(addMonths(month(), -1))}
        onNext={() => goToMonth(addMonths(month(), 1))}
        class=""
      >
        {/* The browser's own lists: a birth date is 400 months back. */}
        <span class="flex min-w-0 justify-center">
          <Head>
            <select
              autocomplete="off"
              aria-label={inputs.text.month}
              class={HEAD}
              onChange={(e) => goToMonth(e.currentTarget.value)}
            >
              <For each={monthNames(ui.locale, "long")}>
                {(name, i) => {
                  const value = (): string =>
                    `${month().slice(0, 4)}-${String(i() + 1).padStart(2, "0")}`;
                  return (
                    <option
                      value={value()}
                      selected={value() === month()}
                      disabled={!isMonthAllowed(value())}
                    >
                      {name}
                    </option>
                  );
                }}
              </For>
            </select>
          </Head>
          <Head>
            <select
              autocomplete="off"
              aria-label={inputs.text.year}
              class={[HEAD, "figures"]}
              onChange={(e) => goToMonth(`${e.currentTarget.value}${month().slice(4)}`)}
            >
              <For each={years()}>
                {(value) => (
                  <option value={String(value)} selected={value === year()}>
                    {localDigits(String(value), ui.locale)}
                  </option>
                )}
              </For>
            </select>
          </Head>
        </span>
      </Stepper>
      <div
        ref={grid}
        role="grid"
        aria-label={monthName(month(), ui.locale)}
        class="mt-1"
        onKeyDown={(e) => {
          const day = dayForKey(e, at());
          if (!day && e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          if (day) go(day);
          else props.onPick(at());
        }}
        onClick={(e) => {
          const cell = e.target.closest<HTMLElement>("[data-day]");
          const day = cell?.dataset.day;
          if (!isDay(day) || !isAllowed(day)) return;
          setAt(day);
          props.onPick(day);
        }}
      >
        <div role="row" class="grid grid-cols-7">
          <For each={weeks()[0] ?? []}>
            {(day) => (
              <span
                role="columnheader"
                aria-label={weekdayName(day, ui.locale, "long")}
                class="py-1 text-center text-micro text-ink-3"
              >
                {weekdayHead(day, ui.locale)}
              </span>
            )}
          </For>
        </div>
        <For each={weeks()}>
          {(week) => (
            <div role="row" class="grid grid-cols-7">
              <For each={week}>
                {(day) => (
                  <Show when={monthOf(day) === month()} fallback={<span role="gridcell" />}>
                    <div
                      role="gridcell"
                      data-day={day}
                      tabindex={day === at() ? 0 : -1}
                      aria-label={nameOf(day)}
                      aria-selected={isEnd(day) || isBetween(day) ? "true" : "false"}
                      aria-current={day === inputs.today ? "date" : undefined}
                      aria-disabled={isAllowed(day) ? undefined : "true"}
                      class={[
                        "figures relative flex h-11 items-center justify-center rounded-cell focus-visible:outline-offset-[-2px] md:h-10",
                        isEnd(day)
                          ? "bg-brand font-semibold text-on-brand focus-visible:outline-offset-2"
                          : isBetween(day)
                            ? "rounded-none bg-brand-soft"
                            : isAllowed(day)
                              ? "cursor-pointer hover:bg-sunken"
                              : "text-ink-3 line-through opacity-60",
                        {
                          "font-semibold underline decoration-2 underline-offset-4":
                            day === inputs.today,
                        },
                      ]}
                    >
                      {localDigits(String(dateOf(day)), ui.locale)}
                    </div>
                  </Show>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <Show when={inputs.today}>
        {(today) => (
          <Show when={isAllowed(today())}>
            <Button variant="quiet" size="small" class="mt-1" onClick={() => props.onPick(today())}>
              {inputs.text.today}
            </Button>
          </Show>
        )}
      </Show>
    </div>
  );
}
