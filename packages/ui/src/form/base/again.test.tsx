// What a form makes of a record that is read again, leaves its list, or is not
// whole yet, and of the next new thing after a save.
import { Show, createSignal } from "solid-js";
import { beforeEach, expect, it, vi } from "vitest";

import {
  Checkbox,
  Field,
  Form,
  RadioGroup,
  Select,
  newRecord,
  useRow,
  type FormSave,
} from "../../form";
import { Confirm } from "../../overlay/Confirm";
import { Dialog } from "../../overlay/Dialog";
import { show, type, until } from "../../testing/render";

const idle: FormSave = { isPending: false, isBlocked: false };
const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const field = (name: string) => $(`[name="${name}"]`);
const send = () => $<HTMLFormElement>("form").requestSubmit();
const body = (fields: FormData) => Object.fromEntries(fields);

const report = vi.fn();
beforeEach(() => {
  report.mockReset();
  vi.stubGlobal("reportError", report);
});

// --- After something new was saved

function note() {
  const onSubmit = vi.fn<(fields: FormData) => Promise<boolean>>(() => Promise.resolve(true));
  const [kind, setKind] = createSignal("a");
  const [hasMore, setMore] = createSignal(false);
  show(() => (
    <Form record={newRecord("note", kind())} save={idle} onSubmit={onSubmit}>
      <Field name="note" label="Note" />
      <Field name="day" label="Day" />
      <Show when={hasMore()}>
        <Field name="more" label="More" />
      </Show>
    </Form>
  ));
  const saved = async (times: number) => {
    await until(() => expect(onSubmit).toHaveBeenCalledTimes(times));
    await until(() => expect(field("note").value).toBe(""));
    await wait(20);
  };
  return { onSubmit, setKind, setMore, saved };
}

it("sends what a part filled in without a word, after the last was saved", async () => {
  const { onSubmit, saved } = note();
  await wait();
  type(field("note"), "first");
  send();
  await saved(1);
  // Nothing in it is new: Enter once more.
  send();
  await wait(20);
  expect(onSubmit).toHaveBeenCalledOnce();
  // A button of the page that puts in today says nothing to the form.
  field("day").value = "2026-12-23";
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(2));
  expect(body(onSubmit.mock.calls[1]![0])).toMatchObject({ note: "", day: "2026-12-23" });
});

it("sends again when a field was added since, or it is about something else", async () => {
  const { onSubmit, setKind, setMore, saved } = note();
  await wait();
  type(field("note"), "first");
  send();
  await saved(1);
  setMore(true);
  await wait(20);
  send();
  await saved(2);
  send();
  await wait(20);
  expect(onSubmit).toHaveBeenCalledTimes(2);
  setKind("b");
  await wait(20);
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(3));
});

// --- All fields come from the record

interface Person {
  id: string;
  name?: string;
  lang?: string;
  half?: string;
  offline?: boolean;
}
const DEPTS = ["a", "b"].map((value) => ({ value, label: value }));

function person(start: Person | undefined) {
  const [record, setRecord] = createSignal<Person | undefined>(start);
  /** From another answer. */
  const [late, setLate] = createSignal<Omit<Person, "id">>({});
  const from = <K extends keyof Omit<Person, "id">>(key: K) => late()[key] ?? record()?.[key];
  show(() => (
    <Form record={record()} save={idle} onSubmit={() => true}>
      <Field name="note" label="Note" />
      <Field name="name" label="Name" defaultValue={from("name")} />
      <Field name="lang" label="Language">
        {(c) => <Select {...c} placeholder="Choose" options={DEPTS} defaultValue={from("lang")} />}
      </Field>
      <RadioGroup name="half" label="Half" options={DEPTS} defaultValue={from("half")} />
      <Checkbox name="offline" label="Offline" defaultChecked={from("offline")} />
    </Form>
  ));
  return { setRecord, setLate };
}

const ALL = { name: "Rina", lang: "b", half: "a", offline: true };

it.each(Object.entries(ALL))(
  "says so when the default of %s comes after the record",
  async (key, value) => {
    const { setLate } = person({ id: "1" });
    await wait(20);
    setLate({ [key]: value });
    await until(() => expect(report).toHaveBeenCalledOnce());
    expect(String(report.mock.calls[0]![0])).toContain(`"${key}" came after the record`);
  },
);

it.each<[string, Person | undefined, Person]>([
  ["loads", undefined, { id: "1", ...ALL }],
  ["is read again", { id: "1" }, { id: "1", ...ALL }],
  [
    "has other values",
    { id: "1", ...ALL },
    { id: "1", name: "R", lang: "a", half: "b", offline: false },
  ],
])("says nothing when the record %s", async (_, first, then) => {
  const { setRecord } = person(first);
  await wait(20);
  setRecord(then);
  await until(() => expect(field("name").value).toBe(then.name));
  await wait(20);
  expect(report).not.toHaveBeenCalled();
});

it("a default that follows from a choice is not late", async () => {
  const { setLate } = person({ id: "1" });
  await wait(20);
  type(field("note"), "x");
  setLate({ name: "Rina" });
  await until(() => expect(field("name").value).toBe("Rina"));
  await wait(20);
  expect(report).not.toHaveBeenCalled();
});

it("another default is not a late one, also in a group of buttons", async () => {
  const { setLate } = person({ id: "1", ...ALL });
  await wait(20);
  setLate({ name: "Rina Akter", lang: "a", half: "b" });
  await until(() => expect(field("name").value).toBe("Rina Akter"));
  await wait(20);
  expect(report).not.toHaveBeenCalled();
});

// --- The record is read again while Save waits

it("sends what the record is after the wait, also in a field that was typed in before", async () => {
  const [record, setRecord] = createSignal({ id: "1", name: "Rina", revision: 3 });
  const [isOld, setOld] = createSignal(false);
  const holds = vi.fn();
  const onSubmit = vi.fn<(fields: FormData, record: { revision: number }) => Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  const save: FormSave = {
    ...idle,
    get outOfDate() {
      return isOld() ? "reading" : undefined;
    },
    async upToDate() {
      await wait();
      // Not shown yet: the form has to look before it sends.
      setRecord({ id: "1", name: "Rina Akter", revision: 4 });
      setOld(false);
      return true;
    },
    holds,
  };
  show(() => (
    <Form record={record()} save={save} onSubmit={onSubmit}>
      <Field name="name" label="Name" defaultValue={record().name} />
      <Field name="note" label="Note" />
    </Form>
  ));
  await wait();
  // Typed and taken back: the browser no longer follows a new default by itself.
  type(field("name"), "R");
  type(field("name"), "Rina");
  type(field("note"), "x");
  setOld(true);
  await wait();
  // Twice, while it waits: that is one save.
  send();
  send();
  await until(() => expect(onSubmit).toHaveBeenCalled());
  await wait(20);
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(body(onSubmit.mock.calls[0]![0])).toEqual({ name: "Rina Akter", note: "x" });
  expect(onSubmit.mock.calls[0]![1].revision).toBe(4);
  expect(holds).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 4 }));
});

// --- A row that leaves its list

it("a dialog keeps its row, the text and what was said when the row leaves the list", async () => {
  const [rows, setRows] = createSignal<{ id: string; name: string }[] | undefined>();
  const [id, setId] = createSignal<string | undefined>("1");
  const [error, setError] = createSignal<unknown>(null);
  const seen: (string | undefined)[] = [];
  const save: FormSave = {
    ...idle,
    get error() {
      return error();
    },
    begin: (name) => (seen.push(name), void setError(null)),
  };
  show(() => {
    const row = useRow(id, rows);
    return (
      <Dialog open={id() !== undefined} onOpenChange={() => setId(undefined)} title="Refuse">
        <p id="who">{row()?.name ?? "loading"}</p>
        <Form record={row()} save={save} onSubmit={() => false}>
          <Field name="reason" label="Reason" />
        </Form>
      </Dialog>
    );
  });
  await until(() => expect($("#who").textContent).toBe("loading"));
  setRows([
    { id: "1", name: "Rina" },
    { id: "2", name: "Karim" },
  ]);
  await until(() => expect($("#who").textContent).toBe("Rina"));
  type(field("reason"), "too late");
  setError("It may have been saved.");
  await wait(20);
  setRows([{ id: "2", name: "Karim" }]);
  await wait(20);
  expect($("#who").textContent).toBe("Rina");
  expect(field("reason").value).toBe("too late");
  expect($("[role=dialog]").textContent).toContain("It may have been saved.");
  // Back in the list, with a new name.
  setRows([
    { id: "2", name: "Karim" },
    { id: "1", name: "Rina Akter" },
  ]);
  await until(() => expect($("#who").textContent).toBe("Rina Akter"));
  expect(field("reason").value).toBe("too late");
  // Another row is another form, also one that is not there yet.
  setId("3");
  await until(() => expect($("#who").textContent).toBe("loading"));
  expect(field("reason").value).toBe("");
  expect($("[role=dialog]").textContent).not.toContain("It may have been saved.");
  setId("2");
  await until(() => expect($("#who").textContent).toBe("Karim"));
  expect(seen.filter(Boolean)).toEqual(["1", "2"]);
});

// --- A question that saves

it.each([
  ["stays when nobody says that it worked", undefined, true],
  ["stays when it did not work", false, true],
  ["goes when it did", true, false],
])("a question with a save %s", async (_, answer, stays) => {
  const [open, setOpen] = createSignal(true);
  const { named } = show(() => (
    <Confirm
      open={open()}
      onOpenChange={setOpen}
      title="Lock?"
      text="No way back."
      action="Lock it"
      save={idle}
      onConfirm={() => answer}
    />
  ));
  await until(() => named("button", "Lock it"));
  named("button", "Lock it").click();
  await wait(50);
  expect(open()).toBe(stays);
});
