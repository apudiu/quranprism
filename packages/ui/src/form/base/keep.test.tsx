// What a form keeps, and what it never does by itself: the rules that stop one
// person's number from being saved under another, or a field from changing
// although nobody touched it.
import { Errored, Show, createSignal, type Accessor } from "solid-js";
import { expect, it, vi } from "vitest";

import {
  Checkbox,
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SaveBar,
  Segmented,
  Select,
  SubmitButton,
  TextArea,
  newRecord,
  type FormSave,
} from "../../form";
import { Dialog } from "../../overlay/Dialog";
import { inputWords } from "../../testing/input-words";
import { describedBy, press, show, type, until } from "../../testing/render";
import {
  Combobox,
  DateInput,
  DateRangeInput,
  InputProvider,
  NumberInput,
  TimeInput,
} from "../inputs";
import { keepTouched } from "./unsaved";

const idle: FormSave = { isPending: false, isBlocked: false };
const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const field = (name: string) => $(`[name="${name}"]`);
const visible = (name: string) => $(`[data-name="${name}"], [name="${name}"]:not([type=hidden])`);
const send = () => $<HTMLFormElement>("form").requestSubmit();
const isUnsaved = () => $("form").hasAttribute("data-unsaved");
const choose = (name: string, value: string) => {
  const select = field(name);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
};
const chosen = (name: string) => $(`[name="${name}"]:checked`)?.value;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === name)!;

const DEPTS = ["a", "b", "c"].map((value) => ({ value, label: `Dept ${value}` }));

// --- C1, C2: another record is another form

interface Person {
  id: string;
  plays: string;
}

function people(save: FormSave = idle, answer: boolean | Promise<boolean> = false) {
  const [person, setPerson] = createSignal<Person | undefined>({ id: "1", plays: "10000" });
  const onSubmit = vi.fn<(fields: FormData, record: Person) => typeof answer>(() => answer);
  show(() => (
    <Form record={person()} save={save} onSubmit={onSubmit}>
      <Field name="plays" label="Plays">
        {(c) => <NumberInput {...c} defaultValue={person()?.plays} />}
      </Field>
      <Field name="note" label="Note" />
      <SaveBar />
    </Form>
  ));
  return { setPerson, onSubmit };
}

it("starts afresh for another record: nothing typed goes along", async () => {
  const { setPerson, onSubmit } = people();
  await wait();
  type(field("plays"), "999999");
  type(field("note"), "for One");
  await until(() => expect(isUnsaved()).toBe(true));
  setPerson({ id: "2", plays: "20000" });
  await until(() => expect(field("plays").value).toBe("20000"));
  expect(field("note").value).toBe("");
  await until(() => expect(isUnsaved()).toBe(false));
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(onSubmit.mock.calls[0]![0].get("plays")).toBe("20000");
  expect(onSubmit.mock.calls[0]![1]).toEqual({ id: "2", plays: "20000" });
});

it("starts afresh while the next record is loading, and sends nothing until it is there", async () => {
  const { setPerson, onSubmit } = people();
  await wait();
  type(field("note"), "for One");
  setPerson(undefined);
  await until(() => expect(field("note").value).toBe(""));
  type(field("note"), "early, for Two");
  send();
  await wait();
  expect(onSubmit).not.toHaveBeenCalled();
  await until(() => expect(button("Save").disabled).toBe(true));
  // It loads: that is the same form, and what was typed stays.
  setPerson({ id: "2", plays: "20000" });
  await until(() => expect(field("plays").value).toBe("20000"));
  expect(field("note").value).toBe("early, for Two");
  await until(() => expect(button("Save").disabled).toBe(false));
});

it("a late answer does not mark the next record as saved, or change it", async () => {
  let answer!: (ok: boolean) => void;
  const { setPerson } = people(idle, new Promise((done) => (answer = done)));
  await wait();
  type(field("plays"), "999999");
  send();
  setPerson({ id: "2", plays: "20000" });
  await until(() => expect(field("plays").value).toBe("20000"));
  type(field("note"), "for Two");
  answer(true);
  await wait(20);
  expect(field("plays").value).toBe("20000");
  expect(field("note").value).toBe("for Two");
  expect(isUnsaved()).toBe(true);
  expect($("form [role=status]").textContent).toBe("Unsaved changes");
});

it("tells the save which record it is about", async () => {
  const begin = vi.fn();
  const { setPerson } = people({ ...idle, begin });
  await until(() => expect(begin).toHaveBeenLastCalledWith("1", { id: "1", plays: "10000" }));
  setPerson({ id: "2", plays: "20000" });
  await until(() =>
    expect(begin).toHaveBeenLastCalledWith("2", expect.objectContaining({ id: "2" })),
  );
});

// --- H1: nobody touched it, so it does not change

/** A record as odd as they come, and every control that can hold a part of it. */
const RECORD = {
  name: "  Rina  ",
  empty: "",
  address: "House 7\r\nRoad 3",
  lang: "gone",
  lang2: "gone",
  kind: "",
  basic: "-500.00",
  rate: "10.555",
  half: "gone",
  unit: "gone",
  offline: "on",
  off: null,
  locked: "fixed",
  lockedLang: "gone",
  starts: "1850-01-31",
  time: "09:00:30",
  days: "0.25",
  from: "2019-01-01",
  to: "2019-01-02",
  narrator: "9",
};

function odd(
  record: Accessor<typeof RECORD>,
  onSubmit: (fields: FormData) => boolean | Promise<boolean>,
) {
  show(() => (
    <InputProvider text={inputWords} today="2026-12-23">
      <Form record={{ id: "1", ...record() }} save={idle} onSubmit={onSubmit}>
        <Field name="name" label="Name" defaultValue={record().name} />
        <Field name="empty" label="Empty" defaultValue={record().empty} />
        <Field name="address" label="Address">
          {(c) => <TextArea {...c} defaultValue={record().address} />}
        </Field>
        <Field name="lang" label="Language" required>
          {(c) => <Select {...c} options={DEPTS} defaultValue={record().lang} />}
        </Field>
        <Field name="lang2" label="Second language">
          {(c) => (
            <Select {...c} placeholder="Choose" options={DEPTS} defaultValue={record().lang2} />
          )}
        </Field>
        <Field name="kind" label="Kind">
          {(c) => <Select {...c} options={DEPTS} defaultValue={record().kind} />}
        </Field>
        <Field name="basic" label="Basic" required>
          {(c) => <NumberInput {...c} defaultValue={record().basic} />}
        </Field>
        <Field name="rate" label="Rate">
          {(c) => <NumberInput {...c} step="0.01" defaultValue={record().rate} />}
        </Field>
        <RadioGroup
          name="half"
          label="Half"
          options={DEPTS}
          defaultValue={record().half}
          required
        />
        <Segmented name="unit" label="Unit" options={DEPTS} defaultValue={record().unit} />
        <Checkbox name="offline" label="Offline" defaultChecked={record().offline === "on"} />
        <Checkbox name="off" label="Off" />
        <Field name="locked" label="Locked" required disabled defaultValue={record().locked} />
        <Field name="lockedLang" label="Locked language" required>
          {(c) => <Select {...c} disabled options={DEPTS} defaultValue={record().lockedLang} />}
        </Field>
        <Field name="starts" label="Starts">
          {(c) => <DateInput {...c} min="2020-01-01" defaultValue={record().starts} />}
        </Field>
        <Field name="time" label="Time">
          {(c) => <TimeInput {...c} defaultValue={record().time} />}
        </Field>
        <Field name="days" label="Days">
          {(c) => <NumberInput {...c} step="0.5" min="1" defaultValue={record().days} />}
        </Field>
        <DateRangeInput
          from={{ name: "from", label: "From", defaultValue: record().from }}
          to={{ name: "to", label: "To", defaultValue: record().to }}
          min="2020-01-01"
        />
        <Field name="narrator" label="Narrator">
          {(c) => (
            <Combobox
              {...c}
              label="Narrator"
              choices={[]}
              defaultChoice={{ value: record().narrator, label: "Karim" }}
            />
          )}
        </Field>
        <Field name="note" label="Note" />
      </Form>
    </InputProvider>
  ));
}

const body = (fields: FormData) =>
  Object.fromEntries([...Object.keys(RECORD), "note"].map((key) => [key, fields.get(key)]));

it.each([
  ["as it was loaded", RECORD],
  [
    "as it was loaded again",
    { ...RECORD, lang: "b", half: "a", unit: "c", basic: "7.00", to: "2019-03-01" },
  ],
])("changing only the note sends the whole record %s", async (_, latest) => {
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() => false);
  const [record, setRecord] = createSignal(RECORD);
  odd(record, onSubmit);
  await wait();
  expect(isUnsaved()).toBe(false);
  setRecord(latest);
  await wait();
  // Going through every field changes nothing either.
  for (const el of $<HTMLFormElement>("form").elements) {
    (el as HTMLElement).focus();
    (el as HTMLElement).blur();
  }
  type(field("note"), "only this");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(body(onSubmit.mock.calls[0]![0])).toEqual({ ...latest, note: "only this" });
});

it("says what a value is that is not offered any more", () => {
  show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <Field name="a" label="A">
        {(c) => <Select {...c} options={DEPTS} defaultValue="gone" defaultLabel="Dyeing" />}
      </Field>
      <Field name="b" label="B">
        {(c) => <Select {...c} options={DEPTS} defaultValue="gone" />}
      </Field>
      <RadioGroup name="c" label="C" options={DEPTS} defaultValue="gone" />
    </Form>
  ));
  const said = (name: string) =>
    (field(name) as unknown as HTMLSelectElement).selectedOptions[0]!.text;
  expect(said("a")).toBe("Dyeing");
  expect(said("b")).toBe("No longer offered");
  expect($("[name=c]:checked").labels![0]!.textContent).toBe("No longer offered");
});

it("chooses nothing for a person who chose nothing", async () => {
  const onSubmit = vi.fn();
  show(() => (
    <Form record={newRecord("one")} save={idle} onSubmit={onSubmit}>
      <Field name="lang" label="Language" required>
        {(c) => <Select {...c} options={DEPTS} />}
      </Field>
    </Form>
  ));
  expect(field("lang").value).toBe("");
  send();
  await until(() => expect(describedBy(field("lang"))).toEqual(["Choose one."]));
  expect(onSubmit).not.toHaveBeenCalled();
});

it("does not ask for what cannot be filled in", async () => {
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() => false);
  show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
      <Field name="isbn" label="ISBN" required disabled />
      <RadioGroup name="half" label="Half" options={DEPTS} required disabled />
    </Form>
  ));
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(Object.fromEntries(onSubmit.mock.calls[0]![0])).toEqual({ isbn: "" });
});

// --- H2: what somebody chose wins, until it is saved or discarded

const FIRST = { lang: "b", half: "a", unit: "a", offline: true, name: "Rina" };

function shared(first: typeof FIRST | undefined, save: FormSave = idle) {
  const [record, setRecord] = createSignal(first);
  const [options, setOptions] = createSignal(DEPTS);
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  show(() => (
    <Form record={record() && { id: "1", ...record() }} save={save} onSubmit={onSubmit}>
      <Field name="name" label="Name" defaultValue={record()?.name} />
      <Field name="lang" label="Language">
        {(c) => <Select {...c} options={options()} defaultValue={record()?.lang} />}
      </Field>
      <RadioGroup name="half" label="Half" options={DEPTS} defaultValue={record()?.half} />
      <Segmented name="unit" label="Unit" options={DEPTS} defaultValue={record()?.unit} />
      <Checkbox name="offline" label="Offline" defaultChecked={record()?.offline} />
      <SaveBar />
    </Form>
  ));
  const all = () => ({
    lang: field("lang").value,
    half: chosen("half"),
    unit: chosen("unit"),
    offline: field("offline").checked,
    name: field("name").value,
  });
  const chooseAll = () => {
    choose("lang", "c");
    $("[name=half][value=c]").click();
    $("[name=unit][value=c]").click();
    field("offline").click();
    type(field("name"), "Rina Akter");
  };
  return { setRecord, setOptions, onSubmit, all, chooseAll };
}
const MINE = { lang: "c", half: "c", unit: "c", offline: false, name: "Rina Akter" };
const THEIRS = { lang: "a", half: "b", unit: "b", offline: true, name: "Theirs" };

it("keeps a choice when somebody else saved another one", async () => {
  const { setRecord, setOptions, all, chooseAll } = shared(FIRST);
  await wait();
  chooseAll();
  setRecord(THEIRS);
  await wait();
  expect(all()).toEqual(MINE);
  await until(() => expect(isUnsaved()).toBe(true));
  // Even when it is not offered any more.
  setOptions(DEPTS.slice(0, 2));
  await wait();
  expect(all()).toEqual(MINE);
  button("Discard").click();
  await until(() => expect(all()).toEqual(THEIRS));
  setRecord(FIRST);
  await until(() => expect(all()).toEqual(FIRST));
});

it("keeps a choice made before the record is there", async () => {
  const { setRecord, all, chooseAll } = shared(undefined);
  await wait();
  chooseAll();
  field("offline").click();
  setRecord(FIRST);
  await wait();
  // Ticked and unticked again is not touched.
  expect(all()).toEqual({ ...MINE, offline: field("offline").checked });
  expect(isUnsaved()).toBe(true);
});

it("keeps what was typed or chosen before the page was live", () => {
  // As the server sent it, and nobody was listening yet.
  document.body.innerHTML = `<form>
    <input name="name" value="Rina">
    <select name="lang"><option selected>a<option>b<option>c</select>
    <input type="radio" name="half" value="a" checked><input type="radio" name="half" value="c">
  </form>`;
  const el = $<HTMLFormElement>("form");
  field("name").value = "Rina Akter";
  field("lang").value = "c";
  $("[name=half][value=c]").checked = true;
  const keeper = keepTouched(el);
  keeper.follow();
  expect(keeper.hasChanges()).toBe(true);
  const options = (field("lang") as unknown as HTMLSelectElement).options;
  options[0]!.defaultSelected = false;
  options[1]!.defaultSelected = true;
  field("name").defaultValue = "Theirs";
  keeper.follow();
  expect(field("name").value).toBe("Rina Akter");
  expect(field("lang").value).toBe("c");
  expect(chosen("half")).toBe("c");
  document.body.replaceChildren();
});

it("once saved, the record counts again", async () => {
  const { setRecord, all, chooseAll } = shared(FIRST);
  await wait();
  chooseAll();
  send();
  await until(() => expect(isUnsaved()).toBe(false));
  expect(all()).toEqual(MINE);
  // As it is read again: one thing was changed by somebody else.
  setRecord({ ...MINE, half: "b" });
  await wait();
  expect(all()).toEqual({ ...MINE, half: "b" });
  expect(isUnsaved()).toBe(false);
  setRecord(THEIRS);
  await wait();
  expect(all()).toEqual(THEIRS);
});

it("goes back to what was saved, not to what was loaded before", async () => {
  const { all, chooseAll } = shared(FIRST);
  await wait();
  chooseAll();
  send();
  await until(() => expect(isUnsaved()).toBe(false));
  type(field("name"), "x");
  choose("lang", "a");
  await until(() => expect(isUnsaved()).toBe(true));
  button("Discard").click();
  await until(() => expect(all()).toEqual(MINE));
});

it("shows what the API kept, once the record was read again", async () => {
  let isRead!: (all: boolean) => void;
  const refreshed = () => new Promise<boolean>((done) => (isRead = done));
  const { all, chooseAll } = shared(FIRST, { ...idle, refreshed });
  await wait();
  chooseAll();
  send();
  await until(() => expect(isUnsaved()).toBe(false));
  expect(all()).toEqual(MINE);
  // Read again, and it says what it said before.
  isRead(true);
  await until(() => expect(all()).toEqual(FIRST));
  expect(isUnsaved()).toBe(false);
});

it.each([
  ["it could not be read again", { id: "1" }, "e-1"],
  ["it is a new one, and empties the form", newRecord("one"), "E-1"],
])("leaves what was saved when %s", async (_, record, left) => {
  show(() => (
    <Form
      record={record}
      save={{ ...idle, refreshed: () => Promise.resolve(false) }}
      onSubmit={() => Promise.resolve(true)}
    >
      <Field name="code" label="Code" defaultValue="E-1" />
    </Form>
  ));
  await wait();
  type(field("code"), "e-1");
  send();
  await wait(20);
  expect(field("code").value).toBe(left);
});

// --- Somebody else changed it meanwhile

/** "Now 12000." */
const CLASH = "Now ";
const said = (name: string) => $(`[data-field=${name}]`).textContent;

it.each([
  ["a text", "note", () => type(field("note"), "mine"), "mine"],
  ["a number", "plays", () => type(field("plays"), "7"), "7"],
  ["a list", "lang", () => choose("lang", "c"), "c"],
  ["a radio button", "kind", () => $("[name=kind][value=c]").click(), "c"],
  ["a tick", "offline", () => $("[name=offline]").click(), true],
  ["a date", "from", () => type(visible("from"), "05-03-2026"), "05-03-2026"],
])(
  "keeps %s that somebody else changed, and says so at the field",
  async (_, name, change, mine) => {
    // With only two answers it is the same one, so nobody is in the way of anybody.
    const isTick = name === "offline";
    const FIRST = {
      note: "old",
      plays: "1.00",
      lang: "a",
      kind: "a",
      offline: false,
      from: "2026-01-01",
    };
    const [r, setRecord] = createSignal(FIRST);
    show(() => (
      <InputProvider text={inputWords} today="2026-12-23">
        <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
          <Field name="note" label="Note" defaultValue={r().note} />
          <Field name="plays" label="Plays">
            {(c) => <NumberInput {...c} defaultValue={r().plays} />}
          </Field>
          <Field name="lang" label="Language">
            {(c) => <Select {...c} options={DEPTS} defaultValue={r().lang} />}
          </Field>
          <RadioGroup name="kind" label="Kind" options={DEPTS} defaultValue={r().kind} />
          <Checkbox name="offline" label="Offline" defaultChecked={r().offline} />
          <Field name="from" label="From">
            {(c) => <DateInput {...c} defaultValue={r().from} />}
          </Field>
        </Form>
      </InputProvider>
    ));
    await wait();
    change();
    await wait(20);
    setRecord({
      note: "hers",
      plays: "2.00",
      lang: "b",
      kind: "b",
      offline: true,
      from: "2026-02-02",
    });
    if (isTick) {
      await wait(30);
      expect(said(name)).not.toContain(CLASH);
      return;
    }
    await until(() => expect(said(name)).toContain(CLASH));
    expect(name === "kind" ? chosen(name) : visible(name).value).toBe(mine);
    // The fields nobody touched here just follow.
    for (const other of ["note", "plays", "lang", "kind", "offline", "from"]) {
      if (other !== name) expect(said(other)).not.toContain(CLASH);
    }
    // Gone with what was typed, and not back with the next change.
    $<HTMLFormElement>("form").reset();
    await until(() => expect(said(name)).not.toContain(CLASH));
    change();
    await wait(30);
    expect(isUnsaved()).toBe(true);
    expect(said(name)).not.toContain(CLASH);
  },
);

it("reads the clash out with the field", async () => {
  const { setPerson } = people();
  await wait();
  type(field("plays"), "7");
  setPerson({ id: "1", plays: "12000" });
  await until(() => expect(describedBy(field("plays"))).toEqual(["Now 12000."]));
});

it("what the API makes of a save is not somebody else's change", async () => {
  const { setPerson } = people(idle, Promise.resolve(true));
  await wait();
  type(field("plays"), "7");
  send();
  await wait(20);
  type(field("plays"), "8");
  setPerson({ id: "1", plays: "7.50" });
  await wait(30);
  expect(field("plays").value).toBe("8");
  expect(said("plays")).not.toContain(CLASH);
});

it("a field that a save sent along unchanged can clash afterwards", async () => {
  const { setPerson } = people(idle, Promise.resolve(true));
  await wait();
  type(field("note"), "a");
  send();
  await wait(20);
  type(field("plays"), "8");
  setPerson({ id: "1", plays: "77777.00" });
  await until(() => expect(said("plays")).toContain(CLASH));
});

it("offers to read again, and gives the focus back to the form", async () => {
  const [outOfDate, setOutOfDate] = createSignal<"reading" | "failed" | undefined>("failed");
  const upToDate = vi.fn(() => {
    setOutOfDate("reading");
    return Promise.resolve(false);
  });
  people({
    ...idle,
    get outOfDate() {
      return outOfDate();
    },
    upToDate,
  });
  await until(() => expect(button("Try again")).toBeTruthy());
  button("Try again").focus();
  button("Try again").click();
  expect(upToDate).toHaveBeenCalledOnce();
  await until(() => expect(document.activeElement).toBe(field("plays")));
});

// --- H4, M5: asked before it is lost

const asked = () => document.querySelector("[role=alertdialog]")?.textContent ?? "";

function inDialog(save: Accessor<FormSave> = () => idle, staysWhileSaving = false) {
  const [open, setOpen] = createSignal(true);
  show(() => (
    <Dialog open={open()} onOpenChange={setOpen} title="Note" staysWhileSaving={staysWhileSaving}>
      <Form record={{ id: "1" }} save={save()} onSubmit={() => false}>
        <Field name="note" label="Note" />
        <FormActions>
          <SubmitButton>Save note</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  ));
  return { open, setOpen };
}

const beside = () => {
  const at = { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" };
  document.body.dispatchEvent(new PointerEvent("pointerdown", at));
  document.body.dispatchEvent(new PointerEvent("pointerup", at));
  document.body.click();
};

it.each([
  ["Escape", () => press($("[role=dialog] input"), "Escape")],
  ["the cross", () => $("[aria-label=Close]").click()],
])("%s asks before it drops what was typed in a dialog", async (_, close) => {
  const { open } = inDialog();
  await until(() => expect(document.activeElement).toBe(field("note")));
  type(field("note"), "typed");
  await until(() => expect(isUnsaved()).toBe(true));
  close();
  await until(() => expect(document.activeElement).toBe(button("Stay")));
  button("Stay").click();
  await until(() => expect(asked()).toBe(""));
  expect(open()).toBe(true);
  expect(field("note").value).toBe("typed");
  close();
  await until(() => expect(asked()).toContain("Leave without saving?"));
  button("Leave").click();
  await until(() => expect(open()).toBe(false));
});

it("offers only to stay in a dialog that cannot be left while it saves", async () => {
  const [isPending, setPending] = createSignal(true);
  const save: FormSave = {
    get isPending() {
      return isPending();
    },
    isBlocked: false,
  };
  const { open } = inDialog(() => save, true);
  await until(() => expect(document.activeElement).toBe(field("note")));
  press(field("note"), "Escape");
  await until(() => expect(document.activeElement).toBe(button("Stay")));
  expect(asked()).toContain("This is being saved");
  expect(document.querySelectorAll("[role=alertdialog] button")).toHaveLength(1);
  button("Stay").click();
  await until(() => expect(asked()).toBe(""));
  expect(open()).toBe(true);
  press(field("note"), "Escape");
  await until(() => expect(asked()).toContain("This is being saved"));
  // Refused: there is something to see behind it now, and one can leave.
  setPending(false);
  await until(() => expect(asked()).toBe(""));
  type(field("note"), "typed");
  await until(() => expect(isUnsaved()).toBe(true));
  press(field("note"), "Escape");
  await until(() => expect(asked()).toContain("Leave without saving?"));
  button("Leave").click();
  await until(() => expect(open()).toBe(false));
});

it("a press beside a dialog does nothing once something was typed", async () => {
  const { open } = inDialog();
  await until(() => expect(document.activeElement).toBe(field("note")));
  type(field("note"), "typed");
  await until(() => expect(isUnsaved()).toBe(true));
  beside();
  await wait(20);
  expect(open()).toBe(true);
  expect(asked()).toBe("");
  type(field("note"), "");
  await until(() => expect(isUnsaved()).toBe(false));
  beside();
  await until(() => expect(open()).toBe(false));
});

it("a dialog asks while its save is running, and closes without a word when it worked", async () => {
  const { open, setOpen } = inDialog(() => ({ ...idle, isPending: true }));
  await until(() => expect(document.activeElement).toBe(field("note")));
  press(field("note"), "Escape");
  await until(() => expect(asked()).toContain("Leave while this is being saved?"));
  expect(open()).toBe(true);
  setOpen(false);
  await until(() => expect(document.querySelector("[role=dialog]")).toBeNull());
  await until(() => expect(asked()).toBe(""));
  // The question is not still there when it opens again.
  setOpen(true);
  await until(() => expect(document.activeElement).toBe(field("note")));
  await wait(50);
  expect(asked()).toBe("");
});

it("the buttons of a form stand in the foot of its dialog, and still send it", async () => {
  const onSubmit = vi.fn();
  show(() => (
    <Dialog open onOpenChange={() => undefined} title="Note">
      <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
        <Field name="note" label="Note" defaultValue="n" />
        <FormActions>
          <SubmitButton>Save note</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  ));
  await until(() => expect(button("Save note")).toBeTruthy());
  expect(button("Save note").closest("form")).toBeNull();
  button("Save note").click();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
});

function guarded(props: Partial<Parameters<typeof Form>[0]>) {
  let guard!: { isUnsaved: () => boolean; ask: (leave: () => void) => void };
  show(
    () => (
      <Form record={{ id: "1" }} save={idle} onSubmit={() => false} {...props}>
        <Field name="name" label="Name" defaultValue="Rina" />
      </Form>
    ),
    { guardLeave: (isUnsaved, ask) => (guard = { isUnsaved, ask }) },
  );
  return guard;
}
const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("asks while a save is running, but not once it was answered", async () => {
  const [isPending, setPending] = createSignal(false);
  let answer!: (ok: boolean) => void;
  const guard = guarded({
    get save() {
      return { ...idle, isPending: isPending() };
    },
    onSubmit: () => {
      setPending(true);
      return new Promise((done) => (answer = done));
    },
  });
  await wait();
  type(field("name"), "Rina Akter");
  send();
  await until(() => expect(guard.isUnsaved()).toBe(true));
  expect(unload()).toBe(true);
  const leave = vi.fn();
  guard.ask(leave);
  await until(() => expect(asked()).toContain("Leave while this is being saved?"));
  button("Stay").click();
  await until(() => expect(asked()).toBe(""));
  // Answered: onSuccess goes to another page, before the form knows that it is saved.
  setPending(false);
  await wait();
  expect(guard.isUnsaved()).toBe(false);
  answer(true);
});

it("a form in a box that is closing holds nobody up", async () => {
  const guard = guarded({});
  await wait();
  type(field("name"), "typed");
  await until(() => expect(guard.isUnsaved()).toBe(true));
  // The question would go with the box, and the press on a link with the question.
  const box = document.createElement("div");
  box.role = "dialog";
  const form = field("name").form!;
  form.before(box);
  box.append(form);
  expect(guard.isUnsaved()).toBe(true);
  box.dataset.closed = "";
  expect(guard.isUnsaved()).toBe(false);
});

it("what is left behind is gone, also when the page stays", async () => {
  const guard = guarded({});
  await wait();
  type(field("name"), "typed");
  await until(() => expect(guard.isUnsaved()).toBe(true));
  let left: string | undefined;
  guard.ask(() => (left = field("name").value));
  await until(() => expect(button("Leave")).toBeTruthy());
  button("Leave").click();
  await until(() => expect(left).toBe("Rina"));
});

it("never holds up somebody who signs in", async () => {
  const guard = guarded({ autocomplete: "on" });
  await wait();
  type(field("name"), "typed");
  await wait();
  expect(guard.isUnsaved()).toBe(false);
  expect(unload()).toBe(false);
  expect(isUnsaved()).toBe(false);
});

// --- H5, M4, M6: what is said about mistakes

const wrong = (name: string, message: string) => ({ fields: [{ field: name, message }] });

function failing(extra: Partial<FormSave> = {}) {
  const [error, setError] = createSignal<unknown>(null);
  const reset = vi.fn(() => void setError(null));
  show(() => (
    <Form
      record={{ id: "1" }}
      save={{ ...idle, ...extra, error: error(), reset }}
      onSubmit={() => false}
    >
      <FormErrors />
      <Field name="name" label="Name" required defaultValue="Rina" />
      <Field name="note" label="Note" />
      <SaveBar />
    </Form>
  ));
  return { setError, reset };
}
const live = () =>
  [...document.querySelectorAll("[role=status]")].map((e) => e.textContent).join("|");

it("Discard takes away what was said, found here or by the API", async () => {
  const { setError, reset } = failing();
  await wait();
  type(field("name"), "");
  send();
  await until(() => expect(describedBy(field("name"))).toEqual(["Fill this in."]));
  button("Discard").click();
  await until(() => expect(describedBy(field("name"))).toEqual([]));
  type(field("name"), "R");
  setError(wrong("name", "Too short."));
  await until(() => expect(describedBy(field("name"))).toEqual(["Too short."]));
  button("Discard").click();
  await until(() => expect(describedBy(field("name"))).toEqual([]));
  expect(reset).toHaveBeenCalled();
});

it("does not take the focus from somebody who went on typing", async () => {
  const { setError } = failing();
  await wait();
  field("name").focus();
  send();
  field("note").focus();
  setError(wrong("name", "Too short."));
  await until(() => expect(describedBy(field("name"))).toEqual(["Too short."]));
  await until(() => expect(live()).toContain("Name: Too short."));
  expect(document.activeElement).toBe(field("note"));
});

it("goes to the mistake when the person waited for the answer", async () => {
  const { setError } = failing();
  await wait();
  type(field("note"), "x");
  await until(() => expect(button("Save").className).not.toContain("invisible"));
  button("Save").focus();
  button("Save").click();
  setError(wrong("name", "Too short."));
  await until(() => expect(document.activeElement).toBe(field("name")));
});

it("says the mistake again when Enter is pressed in the field that has it", async () => {
  failing();
  await wait();
  field("name").focus();
  type(field("name"), "");
  for (let i = 0; i < 2; i++) {
    send();
    await until(() => expect(live()).not.toContain("Name:"));
    await until(() => expect(live()).toContain("Name: Fill this in."));
  }
});

it("takes the message away when the field is corrected", async () => {
  const { setError } = failing();
  await wait();
  type(field("name"), "R");
  setError(wrong("name", "Too short."));
  await until(() => expect(describedBy(field("name"))).toEqual(["Too short."]));
  type(field("name"), "Ri");
  await until(() => expect(describedBy(field("name"))).toEqual([]));
  expect(field("name").hasAttribute("aria-invalid")).toBe(false);
  // Refused again: said again.
  setError(wrong("name", "Too short."));
  await until(() => expect(describedBy(field("name"))).toEqual(["Too short."]));
});

// --- H6

it("the line of the bar takes the focus when its button goes, after a save too", async () => {
  const { all } = shared(FIRST);
  await wait();
  expect(all()).toEqual(FIRST);
  type(field("name"), "x");
  await until(() => expect(button("Save").className).not.toContain("invisible"));
  button("Save").focus();
  button("Save").click();
  await until(() => expect(document.activeElement).toBe($("form [role=status]")));
  expect(document.activeElement!.textContent).toBe("Saved");
});

// --- Privacy: the browser is told on each control not to keep it

it("every control says that the browser is not to fill it in again", () => {
  odd(
    () => RECORD,
    () => false,
  );
  const controls = [...$<HTMLFormElement>("form").elements].filter((el) =>
    el.matches("input:not([type=hidden]), select, textarea"),
  );
  expect(controls.length).toBeGreaterThan(20);
  for (const el of controls) expect(el.getAttribute("autocomplete"), el.outerHTML).toBe("off");
});

// --- The second review: N1 to N8

/** A save like the one useApiMutation makes: begin forgets the last error. */
function saving(first: unknown = null) {
  const [error, setError] = createSignal<unknown>(first);
  const [isHeld, setHeld] = createSignal(false);
  const begin = vi.fn(() => void setError(null));
  const save: FormSave = {
    isPending: false,
    get isBlocked() {
      return isHeld();
    },
    get isHeld() {
      return isHeld();
    },
    get error() {
      return error();
    },
    begin,
  };
  return { save, setError, setHeld, begin };
}

it("keeps what the API refused when the same record is read again", async () => {
  const { save, setError, begin } = saving();
  const { setPerson } = people(save);
  await wait();
  setError(wrong("plays", "Too high."));
  await until(() => expect($("[data-field=plays]").textContent).toContain("Too high."));
  setPerson({ id: "1", plays: "10000" });
  await wait(20);
  setPerson({ id: "1", plays: "12000" });
  await until(() => expect(field("plays").value).toBe("12000"));
  expect($("[data-field=plays]").textContent).toContain("Too high.");
  expect(begin).toHaveBeenCalledOnce();
  setPerson({ id: "2", plays: "20000" });
  await until(() => expect($("[data-field=plays]").textContent).not.toContain("Too high."));
});

it("shows a record whose earlier save is still running, and lets nobody change it", async () => {
  const { save, setHeld } = saving();
  const { onSubmit } = people(save);
  setHeld(true);
  await until(() => expect($("form").hasAttribute("inert")).toBe(true));
  expect(field("plays").value).toBe("10000");
  expect(document.body.textContent).toContain("Still being saved");
  send();
  await wait(20);
  expect(onSubmit).not.toHaveBeenCalled();
  setHeld(false);
  await until(() => expect($("form").hasAttribute("inert")).toBe(false));
  expect(document.body.textContent).not.toContain("Still being saved");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
});

it("the save bar says what went wrong, unless the form has a summary", async () => {
  const { save, setError } = saving();
  const [hasSummary, setSummary] = createSignal(false);
  show(() => (
    <Form record={{ id: "1" }} save={save} onSubmit={() => false}>
      <Show when={hasSummary()}>
        <FormErrors />
      </Show>
      <Field name="note" label="Note" />
      <SaveBar />
    </Form>
  ));
  await wait();
  setError("It is locked.");
  await until(() => expect($("[role=alert]").textContent).toContain("It is locked."));
  setSummary(true);
  await until(() => expect($("[role=alert]").className).toContain("bg-danger-soft"));
  expect(document.querySelectorAll("[role=alert]")).toHaveLength(1);
  setSummary(false);
  await until(() => expect($("[role=alert]").className).not.toContain("bg-danger-soft"));
});

it("a form with neither says it below", async () => {
  const { save, setError } = saving();
  show(() => (
    <Form record={{ id: "1" }} save={save} onSubmit={() => false}>
      <Field name="note" label="Note" />
    </Form>
  ));
  await wait();
  setError("It is locked.");
  await until(() => expect($("[role=alert]").textContent).toContain("It is locked."));
});

it("a form that is emptied after it was sent stays empty, whatever it answers", async () => {
  const onSubmit = vi.fn(async (_fields: FormData, _record: unknown, form: HTMLFormElement) => {
    await wait();
    form.reset();
    return true;
  });
  show(() => (
    <Form record={newRecord("note")} save={idle} onSubmit={onSubmit}>
      <Field name="note" label="Note" required />
      <SaveBar />
    </Form>
  ));
  await wait();
  for (const text of ["first", "first"]) {
    type(field("note"), text);
    send();
    await until(() => expect(field("note").value).toBe(""));
    await wait(30);
    expect(field("note").value).toBe("");
    expect(isUnsaved()).toBe(false);
    expect($("form").textContent).toContain("Saved");
  }
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it("Enter once more does not add a second one, and typing the same again does", async () => {
  const onSubmit = vi.fn(() => Promise.resolve(true));
  show(() => (
    <Form record={newRecord("note")} save={idle} onSubmit={onSubmit}>
      <Field name="note" label="Note" defaultValue="as usual" />
      <SaveBar />
    </Form>
  ));
  await wait();
  type(field("note"), "first");
  send();
  await until(() => expect(field("note").value).toBe("as usual"));
  send();
  await wait(20);
  expect(onSubmit).toHaveBeenCalledOnce();
  type(field("note"), "first");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(2));
});

it("keeps what was typed for the next new one while the last was saved", async () => {
  let answer!: (ok: boolean) => void;
  const onSubmit = vi.fn(() => new Promise<boolean>((done) => (answer = done)));
  show(() => (
    <Form record={newRecord("note")} save={idle} onSubmit={onSubmit}>
      <Field name="note" label="Note" />
    </Form>
  ));
  await wait();
  type(field("note"), "first");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  type(field("note"), "second");
  answer(true);
  await wait(20);
  expect(field("note").value).toBe("second");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(2));
});

it("says Saved once all was read again that it has to wait for", async () => {
  let read!: () => void;
  const settled = () => new Promise<void>((done) => (read = done));
  people({ ...idle, settled }, Promise.resolve(true));
  await wait();
  type(field("note"), "a");
  send();
  await wait(20);
  expect($("form").textContent).not.toContain("Saved");
  read();
  await until(() => expect($("form").textContent).toContain("Saved"));
});

it("a dialog on a record that is held keeps the focus, and gives it to the field after", async () => {
  const { save, setHeld } = saving();
  setHeld(true);
  inDialog(() => save);
  await until(() => expect(document.activeElement!.closest("[role=dialog]")).toBeTruthy());
  expect(document.activeElement!.closest("[inert]")).toBeNull();
  setHeld(false);
  await until(() => expect(document.activeElement).toBe(field("note")));
});

it("two forms cannot have the same save", async () => {
  const { save } = saving();
  const One = () => (
    <Form record={{ id: "1" }} save={save} onSubmit={() => false}>
      <Field name="a" label="A" />
    </Form>
  );
  show(One);
  const { root } = show(() => (
    <Errored fallback={(error) => String(error())}>
      <One />
    </Errored>
  ));
  await until(() => expect(root.textContent).toContain("Each form needs its own."));
});

it("a new thing on a page about another waits until that is known", async () => {
  const [person, setPerson] = createSignal<string>();
  const onSubmit = vi.fn();
  show(() => (
    <Form record={newRecord("reciter", person())} save={idle} onSubmit={onSubmit}>
      <Field name="note" label="Note" />
    </Form>
  ));
  await wait();
  type(field("note"), "early");
  send();
  await wait(20);
  expect(onSubmit).not.toHaveBeenCalled();
  setPerson("1");
  await wait(20);
  expect(field("note").value).toBe("early");
  setPerson("2");
  await until(() => expect(field("note").value).toBe(""));
});

it("takes a record, and nothing that could come from the address", () => {
  const params = { id: "1" as string | undefined };
  const nothing = () => false;
  void [
    () => (
      <Form record={{ id: "1", plays: "5" }} save={idle} onSubmit={(_, r) => r.plays === "5"}>
        x
      </Form>
    ),
    () => (
      <Form record={undefined} save={idle} onSubmit={nothing}>
        x
      </Form>
    ),
    () => (
      // @ts-expect-error a plain text
      <Form record="1" save={idle} onSubmit={nothing}>
        x
      </Form>
    ),
    () => (
      // @ts-expect-error an id
      <Form record={params.id} save={idle} onSubmit={nothing}>
        x
      </Form>
    ),
    () => (
      // @ts-expect-error the address, where the id may be missing
      <Form record={params} save={idle} onSubmit={nothing}>
        x
      </Form>
    ),
    () => (
      // @ts-expect-error what is new has no id that could be sent
      <Form record={newRecord("a")} save={idle} onSubmit={(_, r) => r.id === "1"}>
        x
      </Form>
    ),
    () => (
      <Form
        record={newRecord("a")}
        save={idle}
        // @ts-expect-error braces that forget to say whether it worked
        onSubmit={() => {
          nothing();
        }}
      >
        x
      </Form>
    ),
  ];
});
