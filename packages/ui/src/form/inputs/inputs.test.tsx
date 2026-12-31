import { Show, createSignal, createStore, flush } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import { Field, Form, type FormSave } from "../../form";
import { useForm } from "../base/context";
import { Dialog } from "../../overlay";
import { inputWords } from "../../testing/input-words";
import { describedBy, press, show, type, until } from "../../testing/render";
import {
  Combobox,
  DateInput,
  DateRangeInput,
  InputProvider,
  MonthInput,
  NumberInput,
  ReasonDialog,
  TimeInput,
  type Choice,
} from "./index";

type FormProps = Parameters<typeof Form>[0];

const TODAY = "2026-12-23";
const idle: FormSave = { isPending: false, isBlocked: false, error: null };

function form(content: () => FormProps["children"], locale?: string) {
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() => false);
  const shown = show(
    () => (
      <InputProvider text={inputWords} today={TODAY}>
        <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
          {content()}
        </Form>
      </InputProvider>
    ),
    locale ? { locale } : {},
  );
  const el = shown.$<HTMLFormElement>("form");
  const input = (name: string) =>
    shown.$<HTMLInputElement>(`[data-name="${name}"], [name="${name}"]:not([type=hidden])`);
  return {
    ...shown,
    form: el,
    onSubmit,
    input,
    enter(name: string, text: string) {
      type(input(name), text);
      input(name).dispatchEvent(new FocusEvent("blur"));
      input(name).dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    },
    isUnsaved: () => el.hasAttribute("data-unsaved"),
    /** Sends it, and gives what it sent, or what stands under the fields. */
    async send() {
      onSubmit.mockClear();
      el.requestSubmit();
      await new Promise((done) => setTimeout(done));
      return Object.fromEntries(onSubmit.mock.calls.at(-1)?.[0] ?? new FormData());
    },
  };
}

const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const settle = () => new Promise((done) => setTimeout(done, 20));
/** As a person does it: a list opens only for who is in the field. */
const typeIn = (el: HTMLInputElement, text: string) => {
  el.focus();
  type(el, text);
};

it("a date is written out when it is left, and sent as the API takes it", async () => {
  const { input, enter, send } = form(() => (
    <Field name="on" label="On">
      {(c) => <DateInput {...c} />}
    </Field>
  ));
  enter("on", "৫/১২/২৬");
  expect(input("on").value).toBe("5 Dec 2026");
  expect(await send()).toEqual({ on: "2026-12-05" });
  // Sent with Enter, before it was left.
  type(input("on"), "6-12-2026");
  expect(await send()).toEqual({ on: "2026-12-06" });
  enter("on", "");
  expect(await send()).toEqual({ on: "" });
});

it("what is no date stays as it was typed, and is not sent", async () => {
  const { input, enter, send, onSubmit } = form(() => (
    <Field name="on" label="On">
      {(c) => <DateInput {...c} />}
    </Field>
  ));
  // Each after another that cannot be read either: the message has to follow.
  for (const [text, message] of [
    ["31/2/26", "February 2026 has 28 days."],
    ["30/2/28", "February 2028 has 29 days."],
    ["13/13/26", "Not a date."],
    ["৩১/৪/২৬", "April 2026 has 30 days."],
    ["5 dec", "Not a date."],
    ["12/25/2026", "The day first: 25/12/2026."],
    ["Friday, 5 December 2026", "5 Dec 2026 is a Saturday."],
    ["5/12/226", "All of the year."],
  ] as const) {
    enter("on", text);
    expect(input("on").value).toBe(text);
    await send();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input("on").value).toBe(text);
    expect(describedBy(input("on"))).toEqual([message]);
  }
});

it("limits refuse a date and name the limit; they never make another one of it", async () => {
  const [limits, setLimits] = createSignal<{ min?: string; max?: string }>({ max: TODAY });
  const { input, enter, send, onSubmit } = form(() => (
    <Field name="published" label="Published on">
      {(c) => <DateInput {...c} {...limits()} />}
    </Field>
  ));
  enter("published", "1/1/27");
  expect(input("published").value).toBe("1 Jan 2027");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("published"))).toEqual(["Not after 23 Dec 2026."]);
  // The limit moves after the date was typed.
  type(input("published"), "5/12/26");
  expect(await send()).toEqual({ published: "2026-12-05" });
  setLimits({ max: "2026-12-01" });
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("published"))).toEqual(["Not after 1 Dec 2026."]);
  setLimits({ min: "2026-12-10" });
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("published"))).toEqual(["Not before 10 Dec 2026."]);
  enter("published", "1/1/50");
  expect(input("published").value).toBe("1 Jan 1950");
  // Dashes are no exception, and what was read shows in full.
  enter("published", "26-12-05");
  expect(input("published").value).toBe("26 Dec 2005");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("published"))).toEqual(["Not before 10 Dec 2026."]);
  enter("published", "10-12-26");
  expect(await send()).toEqual({ published: "2026-12-10" });
});

it("a birth date is in the past, also when it is sent at once", async () => {
  const { input, send, onSubmit } = form(() => (
    <Field name="born" label="Born">
      {(c) => <DateInput {...c} birth />}
    </Field>
  ));
  type(input("born"), "3/4/40");
  expect(await send()).toEqual({ born: "1940-04-03" });
  type(input("born"), "24/12/2026");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("born"))).toEqual(["Not after 23 Dec 2026."]);
});

it("a birth date is reached by month and year, without pressing back 400 times", async () => {
  const { $, input, named, send } = form(() => (
    <Field name="born" label="Born">
      {(c) => <DateInput {...c} birth />}
    </Field>
  ));
  await settle();
  click(named("button", "Choose a day"));
  await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
  const lists = () => ({
    month: $<HTMLSelectElement>("select[aria-label=Month]"),
    year: $<HTMLSelectElement>("select[aria-label=Year]"),
  });
  const choose = async (list: HTMLSelectElement, value: string) => {
    list.value = value;
    list.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  };
  const years = [...lists().year.options].map((o) => o.value);
  expect([years[0], years.at(-1)]).toEqual(["1926", "2026"]);
  await choose(lists().year, "1988");
  await choose(lists().month, "1988-02");
  expect($("[role=grid]").getAttribute("aria-label")).toBe("February 1988");
  expect(document.querySelectorAll("[role=gridcell][data-day]")).toHaveLength(29);
  // The arrows and the lists say the same month, over the turn of the year too.
  click(named("button", "Previous month"));
  await settle();
  click(named("button", "Previous month"));
  await settle();
  expect([lists().month.selectedOptions[0]?.text, lists().year.value]).toEqual([
    "December",
    "1987",
  ]);
  click($("[data-day='1987-12-31']"));
  await until(() => expect(input("born").value).toBe("31 Dec 1987"));
  expect(await send()).toEqual({ born: "1987-12-31" });
});

it("the lists of the calendar offer what the limits allow, and end up inside them", async () => {
  const { $, named } = form(() => (
    <Field name="on" label="On">
      {(c) => <DateInput {...c} min="2026-12-10" max="2027-03-05" defaultValue="2026-12-20" />}
    </Field>
  ));
  await settle();
  click(named("button", "Choose a day"));
  await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
  const year = $<HTMLSelectElement>("select[aria-label=Year]");
  const month = () => $<HTMLSelectElement>("select[aria-label=Month]");
  const open = () => [...month().options].filter((o) => !o.disabled).map((o) => o.text);
  expect([...year.options].map((o) => o.value)).toEqual(["2026", "2027"]);
  expect(open()).toEqual(["December"]);
  year.value = "2027";
  year.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  // There is no December 2027 here.
  expect(month().value).toBe("2027-03");
  expect(open()).toEqual(["January", "February", "March"]);
  expect($("[role=gridcell][tabindex='0']").dataset.day).toBe("2027-03-05");
});

it("Today is offered only where today can be chosen", async () => {
  const { $, named, input } = form(() => (
    <>
      <Field name="a" label="A">
        {(c) => <DateInput {...c} min="2026-12-24" />}
      </Field>
      <DateRangeInput from={{ name: "b", label: "B" }} to={{ name: "c", label: "C" }} />
    </>
  ));
  await settle();
  const boxes = () => document.querySelectorAll<HTMLElement>("[aria-haspopup]");
  const today = () =>
    [...document.querySelectorAll("[role=dialog] button")].filter((b) => b.textContent === "Today");
  click(boxes()[0]!);
  await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
  expect(today()).toHaveLength(0);
  press($("[role=grid]"), "Escape");
  await until(() => expect(document.querySelector("[role=grid]")).toBeNull());
  click(boxes()[1]!);
  await until(() => expect(today()).toHaveLength(1));
  click(named("[role=dialog] button", "Today"));
  await until(() => expect(input("b").value).toBe("23 Dec 2026"));
});

it("a date that loads later shows, but not over what was typed", async () => {
  const [day, setDay] = createSignal<string | null>(null);
  const seen: (string | undefined)[] = [];
  const { input, isUnsaved } = form(() => (
    <>
      <Field name="on" label="On">
        {(c) => <DateInput {...c} defaultValue={day()} onRead={(v) => void seen.push(v)} />}
      </Field>
      <Field name="off" label="Off">
        {(c) => <DateInput {...c} defaultValue={day()} />}
      </Field>
    </>
  ));
  type(input("off"), "1/1/27");
  setDay("2026-12-05");
  await until(() => expect(input("on").value).toBe("5 Dec 2026"));
  await until(() => expect(seen).toEqual(["2026-12-05"]));
  expect(input("off").value).toBe("1/1/27");
  expect(isUnsaved()).toBe(true);
});

it("the calendar opens on the date, moves by keyboard and fills in the field", async () => {
  const { $, input, named, send } = form(() => (
    <Field name="on" label="On">
      {(c) => <DateInput {...c} defaultValue="2026-12-31" max="2027-01-20" />}
    </Field>
  ));
  await settle();
  const button = named("button", "Choose a day");
  button.focus();
  click(button);
  await until(() => expect(document.activeElement?.getAttribute("data-day")).toBe("2026-12-31"));
  expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
  expect($("[aria-current=date]").getAttribute("aria-label")).toBe(
    "Wednesday 23 December 2026, Today",
  );
  // Weeks start on Sunday, whatever the language thinks.
  expect($("[role=columnheader]").getAttribute("aria-label")).toBe("Sunday");

  press(document.activeElement!, "ArrowRight");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Friday 1 January 2027");
  press(document.activeElement!, "PageDown");
  // Not past the last day that is allowed.
  expect(document.activeElement?.getAttribute("data-day")).toBe("2027-01-20");
  expect($("[data-day='2027-01-21']").getAttribute("aria-disabled")).toBe("true");
  click($("[data-day='2027-01-21']"));
  expect(input("on").value).toBe("31 Dec 2026");
  press(document.activeElement!, "Home");
  expect(document.activeElement?.getAttribute("data-day")).toBe("2027-01-17");
  press(document.activeElement!, "Enter");
  await until(() => expect(document.querySelector("[role=grid]")).toBeNull());
  expect(input("on").value).toBe("17 Jan 2027");
  expect(document.activeElement).toBe(button);
  expect(await send()).toEqual({ on: "2027-01-17" });
});

it.each([
  ["fa", "۳۱ دسامبر ۲۰۲۶", "۵ دسامبر ۲۰۲۶", "۱٫۵", "−۱۲٫۵", "At least −۲۰.", "۲۰۲۶", "ی"],
  ["bn", "৩১ ডিসে ২০২৬", "৫ ডিসে ২০২৬", "১.৫", "−১২.৫", "At least −২০.", "২০২৬", "রবি"],
])(
  "dates, numbers and the calendar have the digits of the language: %s (LOC-10)",
  async (locale, last, first, half, less, limit, year, sunday) => {
    const { $, input, enter, named, send } = form(
      () => (
        <>
          <Field name="on" label="On">
            {(c) => <DateInput {...c} defaultValue="2026-12-31" />}
          </Field>
          <Field name="pause" label="Pause">
            {(c) => <NumberInput {...c} defaultValue="1.5" min="-20" step="0.5" />}
          </Field>
        </>
      ),
      locale,
    );
    expect(input("on").value).toBe(last);
    expect(input("pause").value).toBe(half);
    // Typed in the digits of any language that we have, and written in those of the page.
    for (const typed of ["5/12/2026", "۵/۱۲/۲۰۲۶", "৫/১২/২০২৬"]) {
      enter("on", "");
      enter("on", typed);
      expect(input("on").value).toBe(first);
    }
    for (const typed of ["-12.5", "-۱۲٫۵", "-১২.৫"]) {
      enter("pause", "");
      enter("pause", typed);
      expect(input("pause").value).toBe(less);
    }
    expect(await send()).toEqual({ on: "2026-12-05", pause: "-12.5" });
    enter("pause", "-30");
    await send();
    await until(() => expect(describedBy(input("pause"))).toEqual([limit]));

    await settle();
    click(named("button", "Choose a day"));
    await until(() => expect($("[data-day='2026-12-05']").textContent).toBe(first.split(" ")[0]));
    expect($<HTMLSelectElement>("[aria-label=Year]").selectedOptions[0]?.text).toBe(year);
    // The whole word where a language has no short one would run into the next.
    expect($("[role=columnheader]").textContent).toBe(sunday);
  },
);

it("without a day to open on there is no calendar, but typing works", () => {
  const shown = show(() => (
    <InputProvider text={inputWords}>
      <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
        <Field name="on" label="On">
          {(c) => <DateInput {...c} />}
        </Field>
      </Form>
    </InputProvider>
  ));
  expect(shown.named<HTMLButtonElement>("button", "Choose a day").disabled).toBe(true);
  expect(shown.$<HTMLInputElement>("[name=on]").disabled).toBe(false);
});

it("a range is chosen in one calendar, first day then last", async () => {
  const seen = vi.fn();
  const { $, input, root, send } = form(() => (
    <DateRangeInput
      from={{ name: "from", label: "First day", required: true }}
      to={{ name: "to", label: "Last day", required: true }}
      onRead={seen}
    />
  ));
  await settle();
  click(root.querySelectorAll("[aria-haspopup]")[0]!);
  await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
  const question = () => $("[role=dialog] p[aria-live].mb-2").textContent;
  expect(question()).toBe("First day");
  click($("[data-day='2026-12-28']"));
  await until(() => expect(question()).toBe("Last day"));
  // Before the first one: that is the first day then.
  click($("[data-day='2026-12-27']"));
  await until(() => expect(input("from").value).toBe("27 Dec 2026"));
  expect(question()).toBe("Last day");
  click($("[data-day='2026-12-29']"));
  await until(() => expect(document.querySelector("[role=grid]")).toBeNull());
  expect(await send()).toEqual({ from: "2026-12-27", to: "2026-12-29" });
  expect(seen).toHaveBeenLastCalledWith("2026-12-27", "2026-12-29");
});

const RANGE = {
  from: { name: "from", label: "First day", defaultValue: "2026-12-10" },
  to: { name: "to", label: "Last day", defaultValue: "2026-12-12" },
};
/** A range of 10 to 12 December, and what a person does with its two buttons. */
async function range() {
  const shown = form(() => <DateRangeInput {...RANGE} />);
  await settle();
  const buttons = [...shown.root.querySelectorAll<HTMLElement>("[aria-haspopup]")];
  const isClosed = () => until(() => expect(document.querySelector("[role=grid]")).toBeNull());
  return {
    ...shown,
    days: () => [shown.input("from").value, shown.input("to").value],
    expanded: () => buttons.map((b) => b.getAttribute("aria-expanded")),
    isClosed,
    async open(which: 0 | 1) {
      buttons[which]!.focus();
      click(buttons[which]!);
      await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
      await settle();
      return buttons[which]!;
    },
    async choose(day: string) {
      click(shown.$(`[data-day='${day}']`));
      await settle();
    },
  };
}

it("the button of the last day never moves a first day that was there before", async () => {
  const { open, choose, days, isClosed, input, send, onSubmit, expanded } = await range();
  const button = await open(1);
  // Only the one that was pressed.
  expect(expanded()).toEqual(["false", "true"]);
  await choose("2026-12-05");
  await isClosed();
  expect(days()).toEqual(["10 Dec 2026", "5 Dec 2026"]);
  expect(document.activeElement).toBe(button);
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("to"))).toEqual(["Ends before it starts."]);
});

it("a first day chosen in an earlier opening stays as well", async () => {
  const { open, choose, days, isClosed } = await range();
  await open(0);
  await choose("2026-12-11");
  await choose("2026-12-20");
  await isClosed();
  await open(1);
  await choose("2026-12-08");
  await isClosed();
  expect(days()).toEqual(["11 Dec 2026", "8 Dec 2026"]);
});

it("a new first day takes away a last day that is before it", async () => {
  const { open, choose, days, isClosed, expanded } = await range();
  await open(0);
  expect(expanded()).toEqual(["true", "false"]);
  await choose("2026-12-11");
  expect(days()).toEqual(["11 Dec 2026", "12 Dec 2026"]);
  // It was chosen just now, so it may still move.
  await choose("2026-12-09");
  expect(days()).toEqual(["9 Dec 2026", "12 Dec 2026"]);
  await choose("2026-12-20");
  await isClosed();
  expect(days()).toEqual(["9 Dec 2026", "20 Dec 2026"]);
  await open(0);
  await choose("2026-12-22");
  expect(days()).toEqual(["22 Dec 2026", ""]);
});

it("the focus goes back to the button that opened the calendar of a range", async () => {
  const { open, choose, isClosed, $ } = await range();
  const first = await open(0);
  await choose("2026-12-10");
  await choose("2026-12-14");
  await isClosed();
  await until(() => expect(document.activeElement).toBe(first));
  // Halfway as well.
  await open(0);
  await choose("2026-12-11");
  press($("[role=grid] [tabindex='0']"), "Escape");
  await isClosed();
  await until(() => expect(document.activeElement).toBe(first));
});

it("a record that ends before it starts can be saved by who did not touch it", async () => {
  const { enter, send, onSubmit } = form(() => (
    <DateRangeInput
      from={{ ...RANGE.from, defaultValue: "2026-12-30" }}
      to={{ ...RANGE.to, defaultValue: "2026-12-28" }}
    />
  ));
  expect(await send()).toEqual({ from: "2026-12-30", to: "2026-12-28" });
  enter("from", "31/12/26");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("a calendar that is opened again starts on the day that is chosen by now", async () => {
  const [open, setOpen] = createSignal(true);
  const [start, setStart] = createSignal("2026-12-05");
  const { CalendarBox } = await import("./live/calendar");
  const { $ } = show(() => (
    <InputProvider text={inputWords} today={TODAY}>
      <CalendarBox
        id="box"
        open={open()}
        onOpenChange={setOpen}
        anchor={() => document.body}
        from={start()}
        start={start()}
        onPick={() => undefined}
      />
    </InputProvider>
  ));
  await until(() => expect(document.querySelector("[role=grid]")).not.toBeNull());
  const content = $("[role=dialog]");
  // Still closing: a browser shows the end of it, and it is not taken away yet.
  content.getAnimations = () => [
    { finished: new Promise(() => undefined) } as unknown as Animation,
  ];
  setOpen(false);
  await settle();
  setStart("2027-03-04");
  setOpen(true);
  await until(() =>
    expect(document.querySelector("[role=grid]")?.getAttribute("aria-label")).toBe("March 2027"),
  );
});

it("a range that ends before it starts is said at its last day, whichever was changed", async () => {
  const { input, enter, send, onSubmit } = form(() => (
    <DateRangeInput
      from={{ name: "from", label: "First day", defaultValue: "2026-12-05" }}
      to={{ name: "to", label: "Last day", defaultValue: "2026-12-05" }}
    />
  ));
  expect(await send()).toEqual({ from: "2026-12-05", to: "2026-12-05" });
  enter("from", "6/12/26");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("to"))).toEqual(["Ends before it starts."]);
});

it("times and numbers are read, or kept and explained", async () => {
  const { input, enter, send, onSubmit } = form(() => (
    <>
      <Field name="at" label="At">
        {(c) => <TimeInput {...c} defaultValue="09:00:00" />}
      </Field>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} step="0.5" max="10" unit="days" />}
      </Field>
      <Field name="change" label="Change">
        {(c) => <NumberInput {...c} min="-5" defaultValue="-1.5" />}
      </Field>
    </>
  ));
  expect(input("at").value).toBe("9:00 am");
  expect(input("change").value).toBe("\u22121.5");
  expect(describedBy(input("days"))).toEqual(["days"]);
  expect([input("days").inputMode, input("change").inputMode]).toEqual(["decimal", "text"]);
  enter("at", "12 am");
  enter("days", "1.50");
  expect(input("at").value).toBe("12:00 am");
  expect(await send()).toEqual({ at: "00:00", days: "1.5", change: "-1.5" });

  for (const [text, message] of [
    ["1.25", "In steps of 0.5."],
    ["1,5", "Not a number."],
    ["1 5", "Not a number."],
    ["8\t5", "Not a number."],
    ["½", "Write 0.5."],
    ["1 1/2", "Write 1.5."],
    ["10.5", "At most 10."],
    ["-1", "At least 0."],
  ] as const) {
    type(input("days"), text);
    await send();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(describedBy(input("days"))).toContain(message);
  }
  enter("days", "");
  enter("at", "21:30 pm");
  await send();
  expect(input("at").value).toBe("21:30 pm");
  expect(describedBy(input("at"))).toEqual(["Not a time."]);
  enter("at", "24:00");
  await send();
  expect(describedBy(input("at"))).toEqual(["12 am for midnight."]);
  enter("at", "9:30:00 PM");
  enter("days", "\u200b1.5\t");
  expect(await send()).toEqual({ at: "21:30", days: "1.5", change: "-1.5" });
});

/** What counts comes a moment after the page. */
const counts = (el: HTMLInputElement): Promise<void> =>
  until(() => {
    type(el, "1");
    press(el, "ArrowUp");
    expect(el.value).toBe("2");
  });

it("a number takes no letters, and what is pasted stays as it was", async () => {
  const { input } = form(() => (
    <>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} />}
      </Field>
      <Field name="plays" label="Plays">
        {(c) => <NumberInput {...c} step="0.01" />}
      </Field>
    </>
  ));
  /** Whether the browser may write it. */
  const isTaken = (name: string, data: string, inputType = "insertText"): boolean =>
    input(name).dispatchEvent(
      new InputEvent("beforeinput", { data, inputType, bubbles: true, cancelable: true }),
    );
  // Letters are refused from the start.
  expect(isTaken("days", "a")).toBe(false);
  await counts(input("days"));
  for (const name of ["days", "plays"]) {
    expect([..."1৫.,-\u2212/½ "].filter((key) => !isTaken(name, key))).toEqual([]);
    expect([..."aZé%@অ:"].filter((key) => isTaken(name, key))).toEqual([]);
    expect(isTaken(name, "12 days", "insertFromPaste")).toBe(true);
    const el = input(name);
    const press = (key: string) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    // An input method such as ibus writes first and tells afterwards.
    type(el, "1");
    press("Process");
    el.value = "1af৫";
    el.dispatchEvent(new CompositionEvent("compositionend", { data: "af৫", bubbles: true }));
    expect([el.value, el.selectionStart]).toEqual(["1৫", 2]);
    // An extension such as Google Input Tools keeps the key and writes the text itself.
    type(el, "125");
    el.select();
    press("a");
    type(el, "a");
    expect([el.value, el.selectionStart, el.selectionEnd]).toEqual(["125", 0, 3]);
    press("6");
    type(el, "1256");
    expect(el.value).toBe("1256");
    // It is pasted, and explained.
    press("v");
    el.value = "days";
    el.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste", bubbles: true }));
    expect(el.value).toBe("days");
  }
});

it("a number is a whole one, unless the form gives another step", async () => {
  const { input } = form(() => (
    <>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} />}
      </Field>
      <Field name="exact" label="Exact">
        {(c) => <NumberInput {...c} step="0.01" />}
      </Field>
      <Field name="all" label="All">
        {(c) => <NumberInput {...c} step="any" />}
      </Field>
    </>
  ));
  const isGood = (name: string, text: string): boolean => {
    type(input(name), text);
    flush();
    return input(name).validity.valid;
  };
  expect(["2", "1.5"].map((n) => isGood("days", n))).toEqual([true, false]);
  expect(["1.25", "1.255"].map((n) => isGood("exact", n))).toEqual([true, false]);
  expect(isGood("all", "1.2555")).toBe(true);
  // Nobody goes from 1 to 2 in hundredths.
  await counts(input("days"));
  for (const name of ["exact", "all"]) {
    type(input(name), "1");
    input(name).dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
    );
    expect(input(name).value).toBe("2");
  }
});

it("the arrows count up and down, on the steps and within the limits", async () => {
  const { input } = form(() => (
    <>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} step="0.5" max="2" />}
      </Field>
      <Field name="more" label="More">
        {(c) => <NumberInput {...c} min="-1" />}
      </Field>
      <Field name="plays" label="Plays">
        {(c) => <NumberInput {...c} step="0.01" />}
      </Field>
    </>
  ));
  const press = (name: string, from: string, key: string): string => {
    const el = input(name);
    type(el, from);
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    return el.value;
  };
  await counts(input("more"));
  expect(["", "0.5", "1.25", "2", "1,5"].map((n) => press("days", n, "ArrowUp"))).toEqual([
    "0.5",
    "1",
    "1.5",
    "2",
    "1,5",
  ]);
  expect(["", "0.5", "1.25", "9"].map((n) => press("days", n, "ArrowDown"))).toEqual([
    "",
    "0",
    "1",
    "2",
  ]);
  expect(["0", "-1"].map((n) => press("more", n, "ArrowDown"))).toEqual(["\u22121", "-1"]);
  expect(press("more", "-7", "ArrowUp")).toBe("\u22121");
  expect(["1249999", "10.50"].map((n) => press("plays", n, "ArrowUp"))).toEqual(["1250000", "11"]);
  expect(["10.50", "0"].map((n) => press("plays", n, "ArrowDown"))).toEqual(["10", "0"]);
});

it("two cells pasted into a number do not become one", async () => {
  const { input, send, onSubmit } = form(() => (
    <Field name="days" label="Days">
      {(c) => <NumberInput {...c} />}
    </Field>
  ));
  const paste = (text: string) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => text } });
    // What is let through the browser writes itself.
    return input("days").dispatchEvent(event);
  };
  // One cell brings a line break after it.
  expect(paste("1500\r\n")).toBe(true);
  expect(paste("1\r\n500\n")).toBe(false);
  expect(input("days").value).toBe("1\t500");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("days"))).toEqual(["Not a number."]);
});

it("a paste changes no number that is only shown, and Ctrl+Z can take one back", () => {
  const { input } = form(() => (
    <>
      <Field name="shown" label="Shown">
        {(c) => <NumberInput {...c} defaultValue="7" />}
      </Field>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} />}
      </Field>
    </>
  ));
  input("shown").readOnly = true;
  const typed = vi.fn(() => true);
  // jsdom has none. The browser puts what it types here on its list for Ctrl+Z.
  Object.assign(document, { execCommand: typed });
  onTestFinished(() => void Reflect.deleteProperty(document, "execCommand"));
  const paste = (name: string) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => "1\n500" } });
    input(name).dispatchEvent(event);
  };
  paste("shown");
  expect(typed).not.toHaveBeenCalled();
  expect(input("shown").value).toBe("7");
  paste("days");
  expect(typed).toHaveBeenCalledExactlyOnceWith("insertText", false, "1\t500");
});

it("a month steps to the one before and after, up to its limits", () => {
  const [month, setMonth] = createSignal("2026-12");
  const { $, named } = show(() => (
    <InputProvider text={inputWords}>
      <MonthInput label="Month" value={month()} onChange={setMonth} min="2026-12" max="2027-01" />
    </InputProvider>
  ));
  const previous = named("button", "Previous month");
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  click(previous);
  expect(month()).toBe("2026-12");
  expect($("[role=group] p").textContent).toBe("December 2026");
  const next = named("button", "Next month");
  next.focus();
  click(next);
  return until(() => {
    expect($("p").textContent).toBe("January 2027");
    click(next);
    expect(month()).toBe("2027-01");
    // Not disabled: the keyboard would lose its place.
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute("aria-disabled")).toBe("true");
  });
});

const PEOPLE: Choice[] = [
  { value: "1", label: "Rina Akter", detail: "R-31" },
  { value: "2", label: "Rina Akter", detail: "R-32" },
  { value: "3", label: "নুসরাত জাহান", detail: "R-12" },
  { value: "4", label: "Imran Hossain" },
];
const options = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);

it("a choice is looked for and taken with the keyboard", async () => {
  const {
    input,
    form: el,
    send,
    isUnsaved,
  } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  await settle();
  typeIn(input("who"), "rina");
  await until(() => expect(options()).toEqual(["Rina AkterR-31", "Rina AkterR-32"]));
  await until(() => expect(document.querySelector("[role=status]")?.textContent).toBe("2 choices"));
  // The first is marked already.
  press(input("who"), "ArrowDown");
  await until(() => {
    const active = input("who").getAttribute("aria-activedescendant");
    expect(document.getElementById(active ?? "")?.textContent).toBe("Rina AkterR-32");
  });
  // Enter takes it, and does not send the form.
  expect(press(input("who"), "Enter")).toBe(false);
  await until(() => expect(document.querySelector("[role=listbox]")).toBeNull());
  expect(input("who").value).toBe("Rina Akter");
  // Which of the two it is: beside the name, for who sees it and for who hears it.
  expect(describedBy(input("who"))).toEqual(["R-32"]);
  expect(document.activeElement).toBe(input("who"));
  expect(isUnsaved()).toBe(true);
  expect(await send()).toEqual({ who: "2" });
  expect(el.querySelectorAll("[role=combobox][name]")).toHaveLength(0);
});

it("text that was not chosen stays and is no answer; an old id is never sent with it", async () => {
  const picked = vi.fn();
  const {
    input,
    enter,
    send,
    onSubmit,
    form: el,
  } = form(() => (
    <Field name="who" label="Who">
      {(c) => (
        <Combobox
          {...c}
          label="Who"
          choices={PEOPLE}
          defaultChoice={{ value: "9", label: "Karim" }}
          onPick={picked}
        />
      )}
    </Field>
  ));
  expect(await send()).toEqual({ who: "9" });
  enter("who", "Karim Uddin");
  expect(picked).toHaveBeenLastCalledWith(null);
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(input("who").value).toBe("Karim Uddin");
  expect(describedBy(input("who"))).toEqual(["Choose one from the list."]);
  press(input("who"), "Escape");
  press(input("who"), "Tab");
  expect(input("who").value).toBe("Karim Uddin");
  // Discard brings the record back, id and all.
  el.reset();
  await settle();
  expect(await send()).toEqual({ who: "9" });
  // Empty is an answer.
  enter("who", "");
  expect(await send()).toEqual({ who: "" });
});

it("the cross takes the choice away, name and all, and Discard brings it back", async () => {
  const picked = vi.fn();
  const {
    input,
    send,
    form: el,
  } = form(() => (
    <Field name="who" label="Who">
      {(c) => (
        <Combobox {...c} label="Who" choices={PEOPLE} defaultChoice={PEOPLE[0]} onPick={picked} />
      )}
    </Field>
  ));
  const cross = () => document.querySelector<HTMLElement>('[aria-label="Clear: Who"]');
  await until(() => expect(cross()).toBeTruthy());
  click(cross()!);
  await settle();
  expect(cross()).toBeNull();
  expect(picked).toHaveBeenLastCalledWith(null);
  input("who").blur();
  await settle();
  expect(input("who").value).toBe("");
  expect(input("who").getAttribute("aria-expanded")).toBe("false");
  expect(await send()).toEqual({ who: "" });
  el.reset();
  await settle();
  expect(input("who").value).toBe("Rina Akter");
  expect(await send()).toEqual({ who: "1" });
});

it("Discard empties a field that had no choice", async () => {
  const {
    input,
    send,
    form: el,
  } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  await until(() => expect(document.querySelector("[role=group], [data-closed]")).toBeTruthy());
  typeIn(input("who"), "imran");
  await until(() => expect(options()).toHaveLength(1));
  click(document.querySelector("[role=option]")!);
  await settle();
  expect(await send()).toEqual({ who: "4" });
  el.reset();
  await settle();
  input("who").blur();
  await settle();
  expect(input("who").value).toBe("");
  expect(await send()).toEqual({ who: "" });
});

it.each(["opened first", "typed at once", "typed before the list was loaded"])(
  "one is found among hundreds, %s",
  async (how) => {
    const many = Array.from({ length: 612 }, (_, i) => ({
      value: `${i + 1}`,
      label: `Worker ${i + 1}`,
    }));
    const { input, send } = form(() => (
      <Field name="who" label="Who">
        {(c) => <Combobox {...c} label="Who" choices={many} />}
      </Field>
    ));
    if (how !== "typed before the list was loaded") await settle();
    input("who").focus();
    if (how === "opened first") {
      click(input("who"));
      await until(() => expect(document.querySelector("[role=listbox]")).toBeTruthy());
      // Only those in sight are drawn.
      expect(options().length).toBeLessThan(100);
    }
    type(input("who"), "Worker 612");
    await until(() => expect(options()).toEqual(["Worker 612"]));
    click(document.querySelector("[role=option]")!);
    await settle();
    expect(await send()).toEqual({ who: "612" });
  },
);

/** Chrome says that a field was left when it is taken out of the page, and jsdom does not. */
function leaveWhatIsTakenOut(): void {
  const leave = (gone: Node): void => {
    const now = document.activeElement;
    if (now instanceof HTMLElement && now !== document.body && gone.contains(now)) now.blur();
  };
  const { removeChild, replaceChild } = Node.prototype;
  const { remove, replaceWith } = Element.prototype;
  Node.prototype.removeChild = function <T extends Node>(this: Node, el: T): T {
    leave(el);
    return removeChild.call(this, el) as T;
  };
  Node.prototype.replaceChild = function <T extends Node>(this: Node, next: Node, el: T): T {
    leave(el);
    return replaceChild.call(this, next, el) as T;
  };
  Element.prototype.remove = function () {
    leave(this);
    remove.call(this);
  };
  Element.prototype.replaceWith = function (...next) {
    leave(this);
    replaceWith.apply(this, next);
  };
  onTestFinished(() => {
    Object.assign(Node.prototype, { removeChild, replaceChild });
    Object.assign(Element.prototype, { remove, replaceWith });
  });
}

it("who types before the full field is there keeps the list, and is told of no mistake", async () => {
  leaveWhatIsTakenOut();
  const { input, form: el } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  const before = input("who");
  typeIn(before, "imran");
  await until(() => expect(options()).toEqual(["Imran Hossain"]));
  expect(before.isConnected).toBe(false);
  expect(document.activeElement).toBe(input("who"));
  await settle();
  expect(options()).toEqual(["Imran Hossain"]);
  expect(el.textContent).not.toContain("list");
});

it("a name typed in full is a choice, but not when two have it", async () => {
  const { enter, send, input } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  await settle();
  type(input("who"), "imran hossain");
  await settle();
  enter("who", "imran hossain");
  await settle();
  expect(await send()).toEqual({ who: "4" });
  type(input("who"), "Rina Akter");
  await settle();
  enter("who", "Rina Akter");
  await settle();
  expect(await send()).toEqual({});
});

it("a name typed in full is a choice also when a longer one begins with it", async () => {
  const places = [
    { value: "north", label: "Dhaka North" },
    { value: "dhk", label: "Dhaka" },
    { value: "old", label: "Old Dhaka" },
  ];
  const { send, input } = form(() => (
    <Field name="where" label="Where">
      {(c) => <Combobox {...c} label="Where" choices={places} />}
    </Field>
  ));
  await settle();
  const leaveWith = async (text: string) => {
    typeIn(input("where"), text);
    await settle();
    input("where").blur();
    await settle();
  };
  await leaveWith("dhaka");
  expect(await send()).toEqual({ where: "dhk" });
  // Part of a name is none, although three match.
  await leaveWith("Dhak");
  expect(await send()).toEqual({});
});

it("a list that fades out does not close the next one", async () => {
  const { input } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  await settle();
  const elsewhere = document.body.appendChild(document.createElement("button"));
  onTestFinished(() => elsewhere.remove());
  input("who").focus();
  type(input("who"), "a");
  await until(() => expect(options().length).toBeGreaterThan(0));
  await settle();
  const list = document.querySelector("[role=listbox]")!;
  for (let el: Element | null = list; el && el !== document.body; el = el.parentElement) {
    el.getAnimations = () => [{ finished: new Promise(() => undefined) } as unknown as Animation];
  }
  click(document.querySelector("[role=option]")!);
  await settle();
  expect(input("who").getAttribute("aria-expanded")).toBe("false");
  expect(list.isConnected).toBe(true);
  // A note takes the focus after a save, and somebody types again at once.
  elsewhere.focus();
  input("who").focus();
  type(input("who"), "a");
  await settle();
  expect(input("who").getAttribute("aria-expanded")).toBe("true");
});

/** A Combobox whose choices are asked for; the test answers. */
function searched(more: { onAdd?: (text: string) => Promise<Choice | null> } = {}) {
  const [answer, setAnswer] = createSignal<{ text?: string; choices: Choice[] }>({
    choices: PEOPLE,
  });
  const [hasFailed, setFailed] = createSignal(false);
  const onSearch = vi.fn();
  const shown = form(() => (
    <Field name="who" label="Who">
      {(c) => (
        <Combobox
          {...c}
          {...more}
          label="Who"
          choices={answer().choices}
          choicesFor={answer().text}
          onSearch={onSearch}
          hasFailed={hasFailed()}
          addLabel={(text) => `Add “${text}”`}
        />
      )}
    </Field>
  ));
  return {
    ...shown,
    onSearch,
    setFailed,
    answer: async (text: string, choices: Choice[]) => {
      setAnswer({ text, choices });
      await settle();
    },
    status: () => document.querySelector("[role=status]")?.textContent,
    active: () => {
      const id = shown.input("who").getAttribute("aria-activedescendant");
      return id && document.getElementById(id)?.textContent;
    },
  };
}

it("a form that was left while it waited for something new sends nothing", async () => {
  let done = (): void => undefined;
  const coming = new Promise<void>((resolve) => (done = resolve));
  /** A control that is still getting what was chosen. */
  const Slow = () => {
    useForm().waitFor(coming);
    return null;
  };
  const onSubmit = vi.fn(() => false);
  const [isHere, setHere] = createSignal(true);
  const { $ } = show(() => (
    <Show when={isHere()}>
      <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
        <Slow />
      </Form>
    </Show>
  ));
  await settle();
  $<HTMLFormElement>("form").requestSubmit();
  await settle();
  setHere(false);
  await settle();
  done();
  await settle();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("answers of a search are shown as they come, and what went wrong is said", async () => {
  const { input, onSearch, answer, status, setFailed } = searched();
  await settle();
  input("who").focus();
  click(input("who"));
  expect(onSearch).toHaveBeenLastCalledWith("");
  type(input("who"), " R-31\u200b ");
  // As a person means it.
  expect(onSearch).toHaveBeenLastCalledWith("R-31");
  await until(() => expect(status()).toBe("Searching"));
  // Found by its code, which its name does not hold: the API knows best.
  await answer("R-31", [{ value: "1", label: "Rina Akter" }]);
  await until(() => expect(options()).toEqual(["Rina Akter"]));
  await answer("R-31", []);
  await until(() => expect(status()).toBe("No one matches."));
  setFailed(true);
  await until(() => expect(status()).toBe("Could not search."));
  setFailed(false);
  // Opened once more it asks once more, for the text that stands there.
  press(input("who"), "Escape");
  await settle();
  onSearch.mockClear();
  press(input("who"), "ArrowDown");
  expect(onSearch).toHaveBeenLastCalledWith("R-31");
});

it("before the first answer it searches, and has nothing to choose or to deny", async () => {
  const { input, status, answer } = searched();
  await settle();
  input("who").focus();
  click(input("who"));
  await until(() => expect(status()).toBe("Searching"));
  expect(options()).toEqual([]);
  await answer("", PEOPLE.slice(0, 1));
  await until(() => expect(options()).toEqual(["Rina AkterR-31"]));
});

it("Enter while it searches leaves the list open for the answer", async () => {
  const { input, answer, setFailed } = searched();
  const isOpen = () => input("who").getAttribute("aria-expanded");
  await settle();
  typeIn(input("who"), "karim");
  await settle();
  // Not sent either.
  expect(press(input("who"), "Enter")).toBe(false);
  await settle();
  expect(isOpen()).toBe("true");
  await answer("karim", [{ value: "3", label: "Karim" }]);
  await until(() => expect(options()).toEqual(["Karim"]));
  press(input("who"), "Enter");
  await settle();
  expect(isOpen()).toBe("false");
  // Nothing more comes after a failure.
  type(input("who"), "karim u");
  setFailed(true);
  await settle();
  expect(isOpen()).toBe("true");
  press(input("who"), "Enter");
  await settle();
  expect(isOpen()).toBe("false");
});

it("the one that a search found is not taken for whoever leaves the field", async () => {
  const { input, answer, send, onSubmit } = searched();
  await settle();
  typeIn(input("who"), "Imran Hossain");
  await answer("Imran Hossain", [PEOPLE[3]!]);
  await until(() => expect(options()).toHaveLength(1));
  input("who").blur();
  await settle();
  await send();
  // There may be another one of that name, whom the answer left out.
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("who"))).toEqual(["Choose one from the list."]);
});

it("nothing can be chosen from the answer to another text", async () => {
  const { input, answer, status, send, onSubmit } = searched();
  await settle();
  typeIn(input("who"), "rina");
  await answer("rina", PEOPLE.slice(0, 2));
  await until(() => expect(options()).toHaveLength(2));
  const row = document.querySelector("[role=option]")!;
  // The next question is not even asked yet: only the page knows that it waits.
  type(input("who"), "karim");
  await settle();
  // The last answer stays to be seen, so that the list does not jump with each letter.
  expect(options()).toHaveLength(2);
  expect(document.querySelector("[role=listbox]")?.getAttribute("aria-busy")).toBe("true");
  await until(() => expect(status()).toBe("Searching"));
  press(input("who"), "ArrowDown");
  await settle();
  expect(input("who").getAttribute("aria-activedescendant")).toBeNull();
  press(input("who"), "Enter");
  click(row);
  await settle();
  expect(input("who").value).toBe("karim");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
  // An answer that comes late is still for another text.
  typeIn(input("who"), "karim u");
  await answer("karim", [{ value: "3", label: "Karim" }]);
  expect(options()).not.toContain("Karim");
  click(document.querySelector("[role=option]")!);
  await settle();
  expect(input("who").value).toBe("karim u");
  await answer("karim u", [{ value: "5", label: "Karim Uddin" }]);
  await until(() => expect(options()).toEqual(["Karim Uddin"]));
});

it("the highlight stays on the person, wherever the row goes", async () => {
  const { input, answer, active, send } = searched();
  await settle();
  typeIn(input("who"), "rina");
  await answer("rina", PEOPLE.slice(0, 2));
  await until(() => expect(options()).toHaveLength(2));
  press(input("who"), "ArrowDown");
  await settle();
  press(input("who"), "ArrowDown");
  await until(() => expect(active()).toBe("Rina AkterR-32"));
  await answer("rina", [{ value: "0", label: "Rina Begum" }, ...PEOPLE.slice(0, 2)]);
  await until(() => expect(options()).toHaveLength(3));
  expect(active()).toBe("Rina AkterR-32");
  press(input("who"), "Enter");
  await settle();
  expect(await send()).toEqual({ who: "2" });
  // Gone from the list: then no other one has it.
  typeIn(input("who"), "rina");
  await settle();
  press(input("who"), "ArrowDown");
  await until(() => expect(active()).toBe("Rina Begum"));
  await answer("rina", PEOPLE.slice(0, 2));
  await until(() => expect(options()).toHaveLength(2));
  expect(active()).toBeNull();
  press(input("who"), "Enter");
  await settle();
  expect(await send()).toEqual({});
});

it("something new is added only when its row is there and chosen", async () => {
  const onAdd = vi.fn((text: string) => Promise.resolve({ value: "new", label: text }));
  const { input, answer, active, send } = searched({ onAdd });
  await settle();
  typeIn(input("who"), "Machine operator");
  await settle();
  // Nobody knows yet whether there is one.
  press(input("who"), "ArrowDown");
  await settle();
  press(input("who"), "Enter");
  await settle();
  expect(onAdd).not.toHaveBeenCalled();
  await answer("Machine operator", []);
  typeIn(input("who"), "Machine operator");
  await until(() => expect(options()).toEqual(["Add “Machine operator”"]));
  // Not chosen: Enter closes the list and no more.
  press(input("who"), "Enter");
  await settle();
  expect(onAdd).not.toHaveBeenCalled();
  press(input("who"), "ArrowDown");
  await settle();
  await until(() => expect(active()).toBe("Add “Machine operator”"));
  press(input("who"), "Enter");
  await settle();
  expect(onAdd).toHaveBeenCalledExactlyOnceWith("Machine operator");
  expect(await send()).toEqual({ who: "new" });
});

it("nothing new is offered after a search that failed", async () => {
  const onAdd = vi.fn(() => Promise.resolve(null));
  const { input, answer, setFailed, status } = searched({ onAdd });
  await settle();
  typeIn(input("who"), "Baker");
  await answer("Baker", []);
  await until(() => expect(options()).toEqual(["Add “Baker”"]));
  // Whether there is a Baker is not known any more.
  setFailed(true);
  await until(() => expect(status()).toBe("Could not search."));
  expect(options()).toEqual([]);
});

it("Enter twice adds one, not two", async () => {
  let done: (added: Choice | null) => void = () => undefined;
  const onAdd = vi.fn(() => new Promise<Choice | null>((resolve) => (done = resolve)));
  const { input, answer, send } = searched({ onAdd });
  await settle();
  typeIn(input("who"), "Baker");
  await answer("Baker", []);
  await until(() => expect(options()).toEqual(["Add “Baker”"]));
  press(input("who"), "ArrowDown");
  await settle();
  press(input("who"), "Enter");
  await settle();
  press(input("who"), "Enter");
  await settle();
  expect(onAdd).toHaveBeenCalledOnce();
  done({ value: "new", label: "Baker" });
  await settle();
  expect(await send()).toEqual({ who: "new" });
});

it("a form that is sent while something new is added waits for it, once", async () => {
  let done: (added: Choice | null) => void = () => undefined;
  const onAdd = vi.fn(() => new Promise<Choice | null>((resolve) => (done = resolve)));
  const { input, answer, send, onSubmit } = searched({ onAdd });
  await settle();
  const add = async (name: string): Promise<void> => {
    typeIn(input("who"), name);
    await answer(name, []);
    await until(() => expect(options()).toEqual([`Add “${name}”`]));
    click(document.querySelector("[role=option]")!);
    await settle();
  };
  await add("Baker");
  expect(await send()).toEqual({});
  expect(await send()).toEqual({});
  expect(input("who").getAttribute("aria-invalid")).not.toBe("true");
  await until(() => expect(document.body.textContent).toContain("Still being saved"));
  done({ value: "new", label: "Baker" });
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(Object.fromEntries(onSubmit.mock.calls[0]![0])).toEqual({ who: "new" });
  // It could not be added: now there is something to choose.
  await add("Cook");
  await send();
  done(null);
  await until(() => expect(input("who").getAttribute("aria-invalid")).toBe("true"));
  expect(onSubmit).not.toHaveBeenCalled();
});

it("what was added does not replace what was typed since", async () => {
  let done: (added: Choice | null) => void = () => undefined;
  const onAdd = vi.fn(() => new Promise<Choice | null>((resolve) => (done = resolve)));
  const { input, answer, send } = searched({ onAdd });
  await settle();
  typeIn(input("who"), "Baker");
  await answer("Baker", []);
  await until(() => expect(options()).toEqual(["Add “Baker”"]));
  click(document.querySelector("[role=option]")!);
  await settle();
  type(input("who"), "Karim");
  done({ value: "new", label: "Baker" });
  await settle();
  expect(input("who").value).toBe("Karim");
  expect(await send()).toEqual({});
});

it.each([
  ["as most browsers say it", { isComposing: true }],
  ["as Safari does", { keyCode: 229 }],
])(
  "Enter while a letter is composed belongs to the keyboard, not to the list, %s",
  async (_, how) => {
    const { input } = form(() => (
      <Field name="who" label="Who">
        {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
      </Field>
    ));
    await settle();
    typeIn(input("who"), "rina");
    await until(() => expect(options()).toHaveLength(2));
    press(input("who"), "ArrowDown");
    await settle();
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      ...how,
      bubbles: true,
      cancelable: true,
    });
    expect(input("who").dispatchEvent(enter)).toBe(true);
    await settle();
    expect(input("who").value).toBe("rina");
    expect(options()).toHaveLength(2);
  },
);

it("a disabled choice opens no list, asks for nothing and is sent as the record has it", async () => {
  const [who, setWho] = createSignal<Choice | null>({ value: "9", label: "Karim" });
  const onSearch = vi.fn();
  const { input, send, onSubmit } = form(() => (
    <Field name="who" label="Who" required disabled>
      {(c) => (
        <Combobox
          {...c}
          label="Who"
          disabled
          choices={PEOPLE}
          choicesFor=""
          onSearch={onSearch}
          defaultChoice={who()}
        />
      )}
    </Field>
  ));
  await settle();
  click(input("who"));
  press(input("who"), "ArrowDown");
  await settle();
  expect(input("who").getAttribute("aria-expanded")).toBe("false");
  expect(onSearch).not.toHaveBeenCalled();
  expect(await send()).toEqual({ who: "9" });
  // Required and empty: nobody could fill it in, so it does not stop the form.
  setWho(null);
  await settle();
  expect(await send()).toEqual({ who: "" });
  expect(onSubmit).toHaveBeenCalled();
});

it("an answer read again into the same object changes the choice that is sent, not only its name", async () => {
  const [record, setRecord] = createStore({
    narrator: { value: "7", label: "Rina", detail: "Editor" },
  });
  const { input, send } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={[]} defaultChoice={record.narrator} />}
    </Field>
  ));
  await settle();
  setRecord((r) => {
    Object.assign(r.narrator, { value: "8", label: "Karim", detail: "Reader" });
  });
  await settle();
  expect(input("who").value).toBe("Karim");
  expect(await send()).toEqual({ who: "8" });
});

it("a choice from a list stays who it was when the list is read again into the same objects", async () => {
  const [list, setList] = createStore([{ value: "7", label: "Rina", detail: "Editor" }]);
  const { input, send } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={list} />}
    </Field>
  ));
  await settle();
  typeIn(input("who"), "rina");
  await until(() => expect(options()).toEqual(["RinaEditor"]));
  press(input("who"), "ArrowDown");
  await settle();
  press(input("who"), "Enter");
  await settle();
  setList((l) => {
    Object.assign(l[0]!, { value: "8", label: "Karim", detail: "Reader" });
  });
  await settle();
  expect(input("who").value).toBe("Rina");
  expect(document.body.textContent).toContain("Editor");
  expect(document.body.textContent).not.toContain("Reader");
  expect(await send()).toEqual({ who: "7" });
});

it("a value outside the limits is not held against who did not touch it", async () => {
  const { enter, send, onSubmit } = form(() => (
    <>
      <Field name="days" label="Days">
        {(c) => <NumberInput {...c} max="30" step="0.5" defaultValue="40.25" />}
      </Field>
      <Field name="on" label="On">
        {(c) => <DateInput {...c} max="2026-12-01" defaultValue="2027-02-03" />}
      </Field>
    </>
  ));
  expect(await send()).toEqual({ days: "40.25", on: "2027-02-03" });
  enter("days", "40.5");
  await send();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("a list does not open in a field that was disabled while somebody was in it", async () => {
  const [isDisabled, setDisabled] = createSignal(false);
  const { input } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} disabled={isDisabled()} />}
    </Field>
  ));
  await settle();
  input("who").focus();
  setDisabled(true);
  await until(() => expect(input("who").disabled).toBe(true));
  press(input("who"), "ArrowDown");
  await settle();
  expect(input("who").getAttribute("aria-expanded")).toBe("false");
});

it.each([
  ["and sent at once", false],
  ["and brought again by the framework", true],
])("text typed before the page was live is no choice of the record, %s", async (_, isReplayed) => {
  const { input, send, onSubmit } = form(() => (
    <Field name="who" label="Who">
      {(c) => (
        <Combobox
          {...c}
          // Before any effect of the part has run, as a person who is faster than the page.
          ref={(el: HTMLInputElement) => {
            el.value = "Imran";
          }}
          label="Who"
          choices={PEOPLE}
          defaultChoice={PEOPLE[0]}
        />
      )}
    </Field>
  ));
  await settle();
  if (isReplayed) {
    // The person is elsewhere by then.
    input("who").dispatchEvent(new InputEvent("input", { bubbles: true }));
    click(input("who"));
    await settle();
  }
  expect(input("who").getAttribute("aria-expanded")).toBe("false");
  expect(input("who").value).toBe("Imran");
  await send();
  // Not the id of the record under another name.
  expect(onSubmit).not.toHaveBeenCalled();
  expect(describedBy(input("who"))).toEqual(["Choose one from the list."]);
});

it("the code of a loaded choice shows, goes with its text and comes back with it", async () => {
  const { input, form: el } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} defaultChoice={PEOPLE[0]} />}
    </Field>
  ));
  await settle();
  expect(describedBy(input("who"))).toEqual(["R-31"]);
  type(input("who"), "Rina Akte");
  await settle();
  expect(describedBy(input("who"))).toEqual([]);
  el.reset();
  await settle();
  expect(describedBy(input("who"))).toEqual(["R-31"]);
});

it("something new can be added from the typed text", async () => {
  const add = vi.fn((text: string) => Promise.resolve({ value: "new", label: text }));
  const { input, send } = form(() => (
    <Field name="position" label="Position">
      {(c) => (
        <Combobox
          {...c}
          label="Position"
          choices={[{ value: "1", label: "Operator" }]}
          onAdd={add}
          addLabel={(text) => `Add “${text}”`}
        />
      )}
    </Field>
  ));
  await settle();
  typeIn(input("position"), "operator");
  await until(() => expect(options()).toEqual(["Operator"]));
  type(input("position"), "Machine operator");
  await until(() => expect(options()).toEqual(["Add “Machine operator”"]));
  click(document.querySelector("[role=option]")!);
  await until(() => expect(document.querySelector("[role=listbox]")).toBeNull());
  expect(await send()).toEqual({ position: "new" });
});

it("a choice that loads later shows, but not over what was typed", async () => {
  const [who, setWho] = createSignal<Choice | null>(null);
  const { input, send, isUnsaved } = form(() => (
    <>
      <Field name="a" label="A">
        {(c) => <Combobox {...c} label="A" choices={PEOPLE} defaultChoice={who()} />}
      </Field>
      <Field name="b" label="B">
        {(c) => <Combobox {...c} label="B" choices={PEOPLE} defaultChoice={who()} />}
      </Field>
    </>
  ));
  await settle();
  type(input("b"), "imr");
  setWho({ value: "9", label: "Karim" });
  await until(() => expect(input("a").value).toBe("Karim"));
  expect(input("b").value).toBe("imr");
  expect(isUnsaved()).toBe(true);
  type(input("b"), "");
  expect(await send()).toEqual({ a: "9", b: "" });
});

it("a reason is asked for, and the box stays when the API refuses", async () => {
  const [open, setOpen] = createSignal(true);
  let answer = false;
  const onReason = vi.fn(() => answer);
  const { $ } = show(() => (
    <InputProvider text={inputWords}>
      <ReasonDialog
        open={open()}
        onOpenChange={setOpen}
        record={{ id: "1" }}
        text="The Reciter is told."
        title="Refuse the recording?"
        action="Refuse"
        save={idle}
        onReason={onReason}
      />
    </InputProvider>
  ));
  await until(() => expect(document.querySelector("textarea")).not.toBeNull());
  expect($("[role=dialog]").textContent).toContain("The Reciter is told.");
  const area = $<HTMLTextAreaElement>("textarea");
  expect(area.name).toBe("reason");
  const send = async () => {
    $<HTMLFormElement>("form").requestSubmit();
    await settle();
  };
  type(area, "   ");
  await send();
  expect(onReason).not.toHaveBeenCalled();
  expect(describedBy(area)).toEqual(["Fill this in."]);
  type(area, " Nobody else is here ");
  await send();
  expect(onReason).toHaveBeenCalledWith("Nobody else is here", { id: "1" });
  expect(open()).toBe(true);
  answer = true;
  await send();
  expect(open()).toBe(false);
});

it("a reason stays open while it is being saved", async () => {
  const [isPending, setPending] = createSignal(true);
  const onOpenChange = vi.fn();
  const { $, named } = show(() => (
    <InputProvider text={inputWords}>
      <ReasonDialog
        open
        onOpenChange={onOpenChange}
        record={{ id: "1" }}
        title="Refuse the recording?"
        action="Refuse"
        save={{ ...idle, isPending: isPending() }}
        onReason={() => true}
      />
    </InputProvider>
  ));
  await until(() => expect(document.querySelector("textarea")).not.toBeNull());
  // While it is saved the box stays, whatever is answered: how it ended has to be seen.
  click(named("button", "Close"));
  await until(() => expect(document.querySelector("[role=alertdialog]")).not.toBeNull());
  expect($("[role=alertdialog]").textContent).toContain("This is being saved");
  expect(document.querySelectorAll("[role=alertdialog] button")).toHaveLength(1);
  expect(onOpenChange).not.toHaveBeenCalled();
  setPending(false);
  await until(() => expect(document.querySelector("[role=alertdialog]")).toBeNull());
  expect(onOpenChange).not.toHaveBeenCalled();
  click(named("button", "Cancel"));
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
});

it("on a phone the calendar comes as a sheet, and starts on the day as well", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  onTestFinished(() => void vi.unstubAllGlobals());
  const { named } = form(() => (
    <Field name="on" label="On">
      {(c) => <DateInput {...c} defaultValue="2026-12-31" />}
    </Field>
  ));
  await settle();
  click(named("button", "Choose a day"));
  await until(() => expect(document.querySelector("[role=dialog]")).toBeTruthy());
  await until(() => expect(document.activeElement?.getAttribute("data-day")).toBe("2026-12-31"));
});

it("Escape closes the list in a dialog, and only the next one the dialog", async () => {
  const [open, setOpen] = createSignal(true);
  show(() => (
    <InputProvider text={inputWords} today={TODAY}>
      <Dialog open={open()} onOpenChange={setOpen} title="Narrator">
        <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
          <Field name="who" label="Who">
            {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
          </Field>
        </Form>
      </Dialog>
    </InputProvider>
  ));
  const box = () => document.querySelector<HTMLInputElement>("[role=combobox]")!;
  // Kobalte counts the keys that are held down.
  const tap = (key: string) => {
    press(box(), key);
    box().dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
  };
  await until(() => expect(document.activeElement).toBe(box()));
  tap("ArrowDown");
  await until(() => expect(document.querySelectorAll("[role=option]").length).toBeGreaterThan(0));
  // The dialog hides everything beside it from a screen reader; not its own list.
  expect(
    document.querySelector("[role=option]")!.closest("[aria-hidden=true], [inert]"),
  ).toBeNull();
  tap("Escape");
  await until(() => expect(box().getAttribute("aria-expanded")).toBe("false"));
  expect(open()).toBe(true);
  tap("Escape");
  await until(() => expect(open()).toBe(false));
});

it("a choice that was taken out and saved follows the record again", async () => {
  const [who, setWho] = createSignal<Choice | null>({ value: "p1", label: "Nusrat Jahan" });
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  const { $ } = show(() => (
    <InputProvider text={inputWords} today={TODAY}>
      <Form record={{ id: "1", who: who() }} save={idle} onSubmit={onSubmit}>
        <Field name="who" label="Who">
          {(c) => <Combobox {...c} label="Who" choices={PEOPLE} defaultChoice={who()} />}
        </Field>
      </Form>
    </InputProvider>
  ));
  const box = $<HTMLInputElement>("[role=combobox]");
  const isUnsaved = () => $("form").hasAttribute("data-unsaved");
  await settle();
  type(box, "");
  await until(() => expect(isUnsaved()).toBe(true));
  $<HTMLFormElement>("form").requestSubmit();
  await until(() => expect(isUnsaved()).toBe(false));
  expect(onSubmit.mock.calls[0]![0].get("who")).toBe("");
  setWho(null);
  await settle();
  setWho({ value: "p9", label: "Karim" });
  await until(() => expect(box.value).toBe("Karim"));
  expect($<HTMLInputElement>("[name=who]").value).toBe("p9");
  expect(isUnsaved()).toBe(false);
});

it("puts the text of a search field where the page begins", async () => {
  const { input } = form(() => (
    <Field name="who" label="Who">
      {(c) => <Combobox {...c} label="Who" choices={PEOPLE} />}
    </Field>
  ));
  // In the direction of what is typed, and at the edge of the page in both fields (LOC-3).
  const isAtEdge = () => {
    expect(input("who").dir).toBe("auto");
    expect(input("who").classList).toContain("from-page-edge");
  };
  isAtEdge();
  input("who").focus();
  type(input("who"), "Ri");
  await until(() => expect(document.querySelector("[role=listbox]")).not.toBeNull());
  await settle();
  isAtEdge();
  expect(input("who").value).toBe("Ri");
});
