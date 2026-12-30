// A field changed here and in the record: what it is now, in words, and the
// button that takes it.
import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";
import { expect, it, vi } from "vitest";

import {
  Field,
  Form,
  FormErrors,
  PasswordInput,
  RadioGroup,
  SaveBar,
  Segmented,
  Select,
  SubmitButton,
  TextArea,
  type FormSave,
} from "../../form";
import { inputWords } from "../../testing/input-words";
import { describedBy, show, type, until } from "../../testing/render";
import {
  Combobox,
  DateInput,
  DateRangeInput,
  InputProvider,
  NumberInput,
  TimeInput,
  type Choice,
} from "../inputs";

const idle: FormSave = { isPending: false, isBlocked: false };
const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const visible = (name: string) => $(`[data-name="${name}"], [name="${name}"]:not([type=hidden])`);
const box = (name: string) => $(`[data-field="${name}"]`);
const useIt = (name: string) =>
  box(name).querySelector<HTMLButtonElement>("[aria-label^='Use this']");
const send = () => $<HTMLFormElement>("form").requestSubmit();
const status = () =>
  [...document.querySelectorAll("[role=status]")].map((e) => e.textContent).join("|");
const choose = (name: string, value: string) => {
  const select = visible(name);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
};

const KINDS = [
  { value: "p", label: "Permanent" },
  { value: "c", label: "Recordings" },
  { value: "t", label: "Trainee" },
];
const RINA = { value: "1", label: "Rina Akter", detail: "E-0032" };
const KARIM = { value: "2", label: "Karim Uddin", detail: "0040" };
const PEOPLE = [RINA, KARIM, { value: "3", label: "Nusrat Jahan" }];

interface All {
  note: string | null;
  long: string;
  plays: string | null;
  kind: string | null;
  way: string | null;
  unit: string;
  from: string | null;
  to: string;
  born: string;
  at: string;
  days: string;
  narrator: Choice | null;
  account: string;
  pin: string;
}
const FIRST: All = {
  note: "old",
  long: "a",
  plays: "40000",
  kind: "p",
  way: "p",
  unit: "p",
  from: "2026-01-01",
  to: "2026-01-31",
  born: "1990-01-01",
  at: "09:00:00",
  days: "1",
  narrator: RINA,
  account: "1111",
  pin: "1",
};

const onPage = vi.fn();

function person(more?: () => JSX.Element, save: FormSave = idle, end = () => <SaveBar />) {
  const [record, setRecord] = createSignal(FIRST);
  const onSubmit = vi.fn<(fields: FormData) => boolean>(() => true);
  onPage.mockReset();
  show(() => (
    <InputProvider text={inputWords} today="2026-12-23">
      <Form record={{ id: "1", ...record() }} save={save} onSubmit={onSubmit}>
        {more?.()}
        <Field name="note" label="Note" defaultValue={record().note ?? ""} />
        <Field name="long" label="Address">
          {(c) => <TextArea {...c} defaultValue={record().long} />}
        </Field>
        <Field name="plays" label="Plays">
          {(c) => <NumberInput {...c} defaultValue={record().plays} />}
        </Field>
        <Field name="kind" label="Kind">
          {(c) => (
            <Select {...c} placeholder="Choose" options={KINDS} defaultValue={record().kind} />
          )}
        </Field>
        <RadioGroup
          name="way"
          label="Way"
          options={KINDS}
          defaultValue={record().way}
          onChange={onPage}
        />
        <Segmented name="unit" label="Unit" options={KINDS} defaultValue={record().unit} />
        <DateRangeInput
          from={{ name: "from", label: "From", defaultValue: record().from }}
          to={{ name: "to", label: "To", defaultValue: record().to }}
        />
        <Field name="born" label="Born">
          {(c) => <DateInput {...c} birth defaultValue={record().born} />}
        </Field>
        <Field name="at" label="At">
          {(c) => <TimeInput {...c} defaultValue={record().at} />}
        </Field>
        <Field name="days" label="Days">
          {(c) => <NumberInput {...c} unit="days" defaultValue={record().days} />}
        </Field>
        <Field name="narrator" label="Narrator">
          {(c) => (
            <Combobox
              {...c}
              label="Narrator"
              choices={PEOPLE}
              defaultChoice={record().narrator}
              onPick={onPage}
            />
          )}
        </Field>
        <Field name="account" label="Account" secret defaultValue={record().account} />
        <Field name="pin" label="Pin">
          {(c) => <PasswordInput {...c} defaultValue={record().pin} />}
        </Field>
        {end()}
      </Form>
    </InputProvider>
  ));
  const change = (other: Partial<All>) => setRecord((r) => ({ ...r, ...other }));
  return { change, onSubmit };
}

const typed = (name: string, text: string) => () => type(visible(name), text);
/** The field, what is done here, what is in the record then, how it is said, what the field shows, what is sent. */
const CASES: [string, keyof All, () => void, Partial<All>, string, string, string][] = [
  ["a text", "note", typed("note", "mine"), { note: "hers" }, 'Now "hers".', "hers", "hers"],
  ["an emptied text", "note", typed("note", "mine"), { note: null }, "Now empty.", "", ""],
  [
    "a whole number",
    "plays",
    typed("plays", "42000"),
    { plays: "45000" },
    "Now 45000.",
    "45000",
    "45000",
  ],
  ["no number", "plays", typed("plays", "42000"), { plays: null }, "Now empty.", "", ""],
  ["a choice", "kind", () => choose("kind", "c"), { kind: "t" }, "Now Trainee.", "t", "t"],
  ["no choice", "kind", () => choose("kind", "c"), { kind: null }, "Now empty.", "", ""],
  [
    "a radio button",
    "way",
    () => $("[name=way][value=c]").click(),
    { way: "t" },
    "Now Trainee.",
    "",
    "t",
  ],
  [
    "one of a few",
    "unit",
    () => $("[name=unit][value=c]").click(),
    { unit: "t" },
    "Now Trainee.",
    "",
    "t",
  ],
  [
    "a date",
    "born",
    typed("born", "2/2/1991"),
    { born: "1992-12-05" },
    "Now 5 December 1992.",
    "5 Dec 1992",
    "1992-12-05",
  ],
  [
    "a first day",
    "from",
    typed("from", "2/1/2026"),
    { from: "2026-01-03" },
    "Now 3 January 2026.",
    "3 Jan 2026",
    "2026-01-03",
  ],
  ["a time", "at", typed("at", "10"), { at: "21:30:00" }, "Now 9:30 pm.", "9:30 pm", "21:30:00"],
  ["a number", "days", typed("days", "2"), { days: "4.5" }, "Now 4.5 days.", "4.5", "4.5"],
  [
    "a person",
    "narrator",
    typed("narrator", "Nus"),
    { narrator: KARIM },
    "Now Karim Uddin, 0040.",
    "Karim Uddin",
    "2",
  ],
  ["nobody", "narrator", typed("narrator", "Nus"), { narrator: null }, "Now empty.", "", ""],
];

it.each(CASES)(
  "says what %s is now, and takes it",
  async (_, name, change, other, said, shown, sent) => {
    const { change: theirs, onSubmit } = person();
    await wait(20);
    change();
    await wait(20);
    theirs(other);
    await until(() => expect(box(name).textContent).toContain(said));
    // Two of the fields follow by themselves, and only this one is spoken of.
    expect(document.querySelectorAll("[aria-label^='Use this']")).toHaveLength(1);
    const button = useIt(name)!;
    button.focus();
    button.click();
    await until(() => expect(useIt(name)).toBeNull());
    expect(box(name).textContent).not.toContain(said);
    expect(box(name).contains(document.activeElement)).toBe(true);
    // Or the button of the list in our look, which takes the place of a <select> when there is time.
    expect(document.activeElement!.matches("input, select, textarea, [aria-haspopup]")).toBe(true);
    if (name !== "way" && name !== "unit") expect(visible(name).value).toBe(shown);
    await wait(20);
    expect($("form").hasAttribute("data-unsaved")).toBe(false);
    send();
    await until(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]![0].get(name) ?? "").toBe(sent);
  },
);

/** Goes on, as with Tab: the parts write a value their own way then. */
const leave = async (name: string) => {
  await wait();
  visible(name).dispatchEvent(new FocusEvent("blur"));
  visible(name).dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
};
/** What is done here, that value as the record has it, and another one, with what the field shows then. */
const SAME: [keyof All, () => void, Partial<All>, Partial<All>, string][] = [
  ["note", typed("note", "mine"), { note: "mine" }, { note: "hers" }, "hers"],
  ["note", typed("note", ""), { note: null }, { note: "hers" }, "hers"],
  ["long", typed("long", "b"), { long: "b" }, { long: "c" }, "c"],
  ["plays", typed("plays", "42000"), { plays: "42000" }, { plays: "45000" }, "45000"],
  ["kind", () => choose("kind", "c"), { kind: "c" }, { kind: "t" }, "t"],
  ["way", () => $("[name=way][value=c]").click(), { way: "c" }, { way: "t" }, "t"],
  ["unit", () => $("[name=unit][value=c]").click(), { unit: "c" }, { unit: "t" }, "t"],
  ["born", typed("born", "2/2/1991"), { born: "1991-02-02" }, { born: "1992-12-05" }, "5 Dec 1992"],
  ["from", typed("from", "2/1/2026"), { from: "2026-01-02" }, { from: "2026-01-03" }, "3 Jan 2026"],
  ["at", typed("at", "10"), { at: "10:00:00" }, { at: "21:30:00" }, "9:30 pm"],
  ["days", typed("days", "2"), { days: "2" }, { days: "4.5" }, "4.5"],
  [
    "narrator",
    typed("narrator", "Nusrat Jahan"),
    { narrator: PEOPLE[2]! },
    { narrator: KARIM },
    "Karim Uddin",
  ],
  ["account", typed("account", "2"), { account: "2" }, { account: "3" }, "3"],
  ["pin", typed("pin", "2"), { pin: "2" }, { pin: "3" }, "3"],
];

it.each(SAME)(
  "%s follows the record again once that has what was entered (%#)",
  async (name, enter, same, other, shown) => {
    const { change } = person();
    await wait(20);
    enter();
    await leave(name);
    await until(() => expect($("form").hasAttribute("data-unsaved")).toBe(true));
    change(same);
    await until(() => expect($("form").hasAttribute("data-unsaved")).toBe(false));
    change(other);
    await wait(30);
    const now = $(`[name="${name}"]:checked`) ?? visible(name);
    expect(now.value).toBe(shown);
    expect($("form").hasAttribute("data-unsaved")).toBe(false);
    expect(box(name).textContent).not.toMatch(/Now |Changed/);
  },
);

it("says what a number is now, also when it was typed in another notation than the record's", async () => {
  const { change: theirs } = person();
  await wait(20);
  type(visible("days"), "4.0");
  await leave("days");
  await until(() => expect(visible("days").value).toBe("4"));
  // Somebody else entered the same, and later something else.
  theirs({ days: "4.0" });
  await wait(20);
  theirs({ days: "9" });
  await until(() => expect(box("days").textContent).toContain("Now 9 days."));
});

it("no longer reads out what the record had once that has what was typed", async () => {
  const { change } = person();
  await wait(20);
  type(visible("plays"), "42000");
  await leave("plays");
  type(visible("note"), "mine");
  change({ plays: "45000", note: "hers" });
  await until(() => expect(status()).toContain("Plays: Now 45000."));
  // One is left, and is still said.
  change({ note: "mine" });
  await until(() => expect(box("note").textContent).not.toContain("Now"));
  await wait(80);
  expect(status()).toContain("Plays: Now 45000.");
  change({ plays: "42000" });
  await until(() => expect(box("plays").textContent).not.toContain("Now"));
  await until(() => expect(status()).not.toContain("Now"));
  // Nor when it ends before it was read out.
  change({ note: "hers" });
  type(visible("note"), "his");
  change({ note: "theirs" });
  await until(() => expect(box("note").textContent).toContain('Now "theirs".'));
  change({ note: "his" });
  await wait(120);
  expect(status()).not.toContain("Now");
});

it("goes to the button of a group that is chosen now, and tells the page", async () => {
  const { change } = person();
  await wait(20);
  $("[name=way][value=c]").click();
  change({ way: "t" });
  await until(() => expect(useIt("way")).toBeTruthy());
  onPage.mockReset();
  useIt("way")!.click();
  expect(document.activeElement).toBe($("[name=way][value=t]"));
  expect(onPage).toHaveBeenCalledExactlyOnceWith("t");
});

it("tells the page which person was taken", async () => {
  const { change } = person();
  await wait(20);
  type(visible("narrator"), "Nus");
  change({ narrator: KARIM });
  await until(() => expect(useIt("narrator")).toBeTruthy());
  onPage.mockReset();
  useIt("narrator")!.click();
  expect(onPage).toHaveBeenCalledExactlyOnceWith(KARIM);
  await until(() => expect(describedBy(visible("narrator"))).toEqual(["0040"]));
  expect($("[role=combobox]").getAttribute("aria-expanded")).toBe("false");
});

it("tells the page when nobody was taken", async () => {
  const { change } = person();
  await wait(20);
  type(visible("narrator"), "Nusrat Jahan");
  await leave("narrator");
  change({ narrator: null });
  await until(() => expect(useIt("narrator")).toBeTruthy());
  onPage.mockReset();
  useIt("narrator")!.click();
  expect(onPage).toHaveBeenCalledExactlyOnceWith(null);
});

it.each(["account", "pin"] as const)("says of %s only that it has changed", async (name) => {
  const { change } = person();
  await wait(20);
  type(visible(name), "2222");
  change({ [name]: "987654321" });
  await until(() => expect(box(name).textContent).toContain("Changed since you opened this"));
  await wait(80);
  expect(document.body.textContent).not.toContain("987654321");
  expect(status()).toContain("Changed since you opened this");
  expect(useIt(name)).toBeNull();
});

it("says only that it has changed when nobody knows what the choice is called", async () => {
  const { change } = person();
  await wait(20);
  choose("kind", "c");
  change({ kind: "gone" });
  await until(() => expect(box("kind").textContent).toContain("Changed since you opened this"));
  expect(useIt("kind")).toBeNull();
});

it("cuts a long text, and opens it", async () => {
  const { change } = person();
  const long = `House 12, Road 5\n${"Dhanmondi ".repeat(20)}the end`;
  await wait(20);
  type(visible("long"), "mine");
  change({ long });
  await until(() => expect(box("long").textContent).toContain('Now "House 12, Road 5'));
  const said = () => box("long").querySelector("p")!.textContent;
  expect(said()).toMatch(/ Dhanmondi…"\.$/);
  expect(said().length).toBeLessThan(140);
  const more = [...box("long").querySelectorAll("button")].find(
    (b) => b.textContent === "Show all",
  )!;
  expect(more.getAttribute("aria-expanded")).toBe("false");
  more.click();
  await until(() => expect(said()).toBe(`Now "${long}".`));
  expect(more.textContent).toBe("Show less");
  // The whole of it is taken, not what is shown.
  more.click();
  useIt("long")!.click();
  expect(visible("long").value).toBe(long);
});

it("reads each one out once, and again only when it is another value", async () => {
  const { change } = person();
  await wait(20);
  const heard: string[] = [];
  const observer = new MutationObserver(() => {
    const text = status().replaceAll("|", "").replace("Unsaved changes", "");
    if (text && heard.at(-1) !== text) heard.push(text);
    if (!text) heard.push("");
  });
  observer.observe($("form").parentElement!, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  type(visible("plays"), "42000");
  change({ plays: "45000" });
  await until(() => expect(heard.filter(Boolean)).toHaveLength(1));
  // Past the very value of the record, too.
  for (const text of ["420001", "45000", "450001", "44000"]) type(visible("plays"), text);
  change({ note: "hers" });
  await wait(100);
  expect(heard.filter(Boolean)).toEqual(["Plays: Now 45000."]);
  change({ plays: "46000" });
  await until(() =>
    expect(heard.filter(Boolean)).toEqual(["Plays: Now 45000.", "Plays: Now 46000."]),
  );
  observer.disconnect();
});

it.each<[string, () => void]>([
  ["the value was taken", () => useIt("plays")!.click()],
  ["a save", send],
  ["the changes were discarded", () => $<HTMLFormElement>("form").reset()],
])("reads the same value out again after %s: that is another clash", async (_, end) => {
  const { change } = person();
  await wait(20);
  type(visible("plays"), "42000");
  change({ plays: "45000" });
  await until(() => expect(status()).toContain("Plays: Now 45000."));
  end();
  await until(() => expect(status()).not.toContain("Now 45000"));
  change({ plays: "42000" });
  await wait(60);
  type(visible("note"), "mine");
  change({ note: "hers" });
  await until(() => expect(status()).toContain("Note"));
  type(visible("plays"), "43000");
  change({ plays: "45000" });
  await until(() => expect(status()).toContain("Plays: Now 45000."));
});

it.each<[string, (() => JSX.Element) | undefined, (() => JSX.Element) | undefined]>([
  ["the save bar", undefined, undefined],
  ["the summary", () => <FormErrors />, undefined],
  ["a line under the form", undefined, () => <SubmitButton>Send</SubmitButton>],
])("two of them have their own line and button, and %s says how many", async (_, more, end) => {
  const { change } = person(more, idle, end);
  await wait(20);
  type(visible("plays"), "42000");
  type(visible("note"), "mine");
  change({ plays: "45000" });
  await until(() => expect(box("plays").textContent).toContain("Now 45000."));
  expect(document.body.textContent).not.toContain("fields have changed");
  change({ note: "hers" });
  await until(() => expect(box("note").textContent).toContain('Now "hers".'));
  expect(document.body.textContent.match(/2 fields have changed/g)).toHaveLength(1);
  expect(document.querySelector("[role=alert]")).toBeNull();
  useIt("plays")!.click();
  await until(() => expect(document.body.textContent).not.toContain("fields have changed"));
  expect(visible("plays").value).toBe("45000");
  expect(visible("note").value).toBe("mine");
  expect(box("note").textContent).toContain('Now "hers".');
  // What is typed into it now is an ordinary change.
  type(visible("plays"), "43000");
  await wait(20);
  expect(box("plays").textContent).not.toContain("Now ");
});

it("Save stops again when the value has changed once more since it was said", async () => {
  const [isOld, setOld] = createSignal(false);
  let next: Partial<All> = {};
  const save: FormSave = {
    ...idle,
    get outOfDate() {
      return isOld() ? "reading" : undefined;
    },
    async upToDate() {
      await wait();
      change(next);
      setOld(false);
      return true;
    },
  };
  const { change, onSubmit } = person(undefined, save);
  await wait(20);
  type(visible("plays"), "42000");
  change({ plays: "45000" });
  await until(() => expect(box("plays").textContent).toContain("Now 45000."));
  next = { plays: "50000" };
  setOld(true);
  await wait(20);
  send();
  await until(() => expect(box("plays").textContent).toContain("Now 50000."));
  await wait(20);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(visible("plays"));
  // Seen: the same again does not stop it.
  setOld(true);
  await wait(20);
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(onSubmit.mock.calls[0]![0].get("plays")).toBe("42000");
});
