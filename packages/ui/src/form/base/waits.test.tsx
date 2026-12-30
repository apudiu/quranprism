// A form that was asked to save and waits: it says for what.
import { Show, createSignal } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import { Field, Form, SaveBar, newRecord, type FormSave } from "../../form";
import { Confirm } from "../../overlay/Confirm";
import { inputWords } from "../../testing/input-words";
import { press, show, type, until } from "../../testing/render";
import { InputProvider, ReasonDialog } from "../inputs";
import { useRow } from "./row";

const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

it.each([
  ["the bar", true],
  ["a line under the form", false],
])("%s says for what the form waits, once that takes a moment", async (_, hasBar) => {
  const [why, setWhy] = createSignal<"saving" | "reading" | undefined>("saving");
  let go!: () => void;
  const save: FormSave = {
    isPending: false,
    isBlocked: false,
    get outOfDate() {
      return why();
    },
    upToDate: () => new Promise((done) => (go = () => done(true))),
  };
  const onSubmit = vi.fn(() => true);
  show(() => (
    <Form record={{ id: "1" }} save={save} onSubmit={onSubmit}>
      <Field name="note" label="Note" />
      {hasBar ? <SaveBar /> : undefined}
    </Form>
  ));
  await wait();
  type(field("note"), "x");
  await wait(20);
  expect(document.body.textContent).not.toContain("Still being saved");
  const form = document.querySelector("form")!;
  form.requestSubmit();
  await until(() => expect(document.body.textContent).toContain("Still being saved"));
  expect(document.body.textContent.match(/Still being saved/g)).toHaveLength(1);
  expect(form.hasAttribute("inert")).toBe(false);
  setWhy("reading");
  await until(() => expect(document.body.textContent).toContain("Being read again"));
  setWhy(undefined);
  go();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  await until(() => expect(document.body.textContent).not.toContain("Being read again"));
});

it.each([
  ["no field is empty", "Rina", undefined],
  ["the empty one was emptied by the person", "Rina", ""],
])("does not wait for what the page still reads when %s", async (_, name, typed) => {
  const save: FormSave = {
    isPending: false,
    isBlocked: false,
    firstReads: () => new Promise(() => undefined),
  };
  const onSubmit = vi.fn(() => true);
  show(() => (
    <Form record={{ id: "1" }} save={save} onSubmit={onSubmit}>
      <Field name="name" label="Name" defaultValue={name} />
    </Form>
  ));
  await wait(20);
  if (typed !== undefined) type(field("name"), typed);
  document.querySelector("form")!.requestSubmit();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
});

it("does not wait for what the page still reads before it sends something new", async () => {
  const firstReads = vi.fn(() => new Promise<void>(() => undefined));
  const save: FormSave = { isPending: false, isBlocked: false, firstReads };
  const onSubmit = vi.fn(() => true);
  show(() => (
    <Form record={newRecord("greeting")} save={save} onSubmit={onSubmit}>
      <Field name="name" label="Name" />
      <Field name="note" label="Note" />
    </Form>
  ));
  await wait(20);
  type(field("name"), "Rina");
  document.querySelector("form")!.requestSubmit();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(firstReads).not.toHaveBeenCalled();
});

type Kind = "a question" | "a question with a field" | "a reason";
/** One of the boxes that ask, open, with a save that was pressed in it. */
async function asking(kind: Kind) {
  const [waitsFor, setWaitsFor] = createSignal<"saving" | "reading" | undefined>("saving");
  const [record, setRecord] = createSignal<{ id: string } | undefined>({ id: "1" });
  const [isPending, setPending] = createSignal(false);
  const onOpenChange = vi.fn();
  const save: FormSave = {
    get isPending() {
      return isPending();
    },
    isBlocked: false,
    get waitsFor() {
      return isPending() ? waitsFor() : undefined;
    },
    get isGone() {
      return record() === undefined;
    },
  };
  const onConfirm = () => {
    setPending(true);
    return new Promise<boolean>(() => undefined);
  };
  const [isOpen, setOpen] = createSignal(true);
  const { named } = show(() => (
    <InputProvider text={inputWords}>
      {kind === "a reason" ? (
        <ReasonDialog
          open={isOpen()}
          onOpenChange={onOpenChange}
          record={record()}
          title="Approve?"
          action="Approve it"
          save={save}
          onReason={onConfirm}
        />
      ) : (
        <Confirm
          open={isOpen()}
          onOpenChange={onOpenChange}
          title="Approve?"
          text="No way back."
          action="Approve it"
          save={save}
          fields={kind === "a question" ? undefined : () => <Field name="note" label="Note" />}
          onConfirm={onConfirm}
        />
      )}
    </InputProvider>
  ));
  await until(() => named("button", "Approve it"));
  await wait(20);
  if (kind === "a reason") type(field("reason"), "no");
  const cancel = () => named<HTMLButtonElement>("button", "Cancel");
  const text = () => document.querySelector("[role=dialog], [role=alertdialog]")?.textContent;
  return {
    setWaitsFor,
    setRecord,
    setOpen,
    onOpenChange,
    cancel,
    text,
    go: () => named("button", "Approve it").click(),
  };
}
const KINDS: Kind[] = ["a question", "a question with a field", "a reason"];

it.each(KINDS)("%s says for what it waits and can be left, until it is sent", async (kind) => {
  const { setWaitsFor, onOpenChange, cancel, text, go } = await asking(kind);
  go();
  await wait(50);
  expect(text()).not.toContain("Still being saved");
  expect(cancel().disabled).toBe(false);
  await until(() => expect(text()).toContain("Still being saved"));
  expect(text()!.match(/Still being saved/g)).toHaveLength(1);
  setWaitsFor("reading");
  await until(() => expect(text()).toContain("Being read again"));
  cancel().click();
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  onOpenChange.mockClear();
  if (kind !== "a reason") {
    press(cancel(), "Escape");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    onOpenChange.mockClear();
  }
  // Sent: now its answer has to be seen.
  setWaitsFor(undefined);
  await until(() => expect(cancel().disabled).toBe(true));
  expect(text()).not.toContain("Being read again");
  press(cancel(), "Escape");
  await wait(20);
  expect(onOpenChange).not.toHaveBeenCalled();
});

it.each(KINDS)(
  "%s says that what it asks about has gone, and not while it closes",
  async (kind) => {
    if (kind !== "a reason") movingOut();
    const { setRecord, setOpen, cancel, text } = await asking(kind);
    expect(text()).not.toContain("Not there any more");
    setRecord(undefined);
    await until(() => expect(text()).toContain("Not there any more"));
    expect(cancel().disabled).toBe(false);
    setOpen(false);
    await until(() => expect(text() ?? "").not.toContain("Not there any more"));
  },
);

/** A box that moves out of sight is there for a moment longer, as in a browser. */
function movingOut(): void {
  let end!: () => void;
  const finished = new Promise<void>((done) => (end = done));
  const moves = [{ playState: "running", playbackRate: 1, finished }];
  Element.prototype.getAnimations = function (this: Element) {
    return (this.hasAttribute("data-closed") ? moves : []) as unknown as Animation[];
  };
  onTestFinished(() => {
    end();
    Reflect.deleteProperty(Element.prototype, "getAnimations");
  });
}

it("after a reason that worked the focus goes back, although the row is gone", async () => {
  movingOut();
  const save: FormSave = { isPending: false, isBlocked: false };
  const [id, setId] = createSignal<string>();
  const [isOpen, setOpen] = createSignal(false);
  const rows = [{ id: "1", name: "Rina" }];
  show(() => {
    const row = useRow(id, () => rows);
    return (
      <InputProvider text={inputWords}>
        <button onClick={() => (setId("1"), setOpen(true))}>Refuse Rina</button>
        <ReasonDialog
          open={isOpen()}
          onOpenChange={setOpen}
          record={row()}
          title="Refuse?"
          action="Refuse"
          save={save}
          onReason={() => {
            // As onSuccess does: the form goes, and the box a moment later.
            setId(undefined);
            return true;
          }}
        />
      </InputProvider>
    );
  });
  await wait(20);
  const opener = document.querySelector("button")!;
  opener.focus();
  opener.click();
  await until(() => expect(document.activeElement).toBe(field("reason")));
  type(field("reason"), "no");
  field("reason").form!.requestSubmit();
  await until(() => expect(document.querySelector("[role=dialog][data-closed]")).toBeTruthy());
  await until(() => expect(document.activeElement).toBe(opener));
  await wait(100);
  expect(document.activeElement).toBe(opener);
});

it("a question gives the focus back, although a field of it goes as it closes", async () => {
  movingOut();
  const [isOpen, setOpen] = createSignal(false);
  const [hasField, setField] = createSignal(true);
  const { named } = show(() => (
    <>
      <button onClick={() => setOpen(true)}>Lock</button>
      <Confirm
        open={isOpen()}
        onOpenChange={setOpen}
        title="Lock?"
        text="No way back."
        action="Lock it"
        fields={() => (
          <Show when={hasField()}>
            <Field name="note" label="Note" />
          </Show>
        )}
        onConfirm={() => {
          setField(false);
          return true;
        }}
      />
    </>
  ));
  await wait(20);
  const opener = document.querySelector("button")!;
  opener.focus();
  opener.click();
  await until(() => expect(document.activeElement).toBe(named("button", "Cancel")));
  field("note").focus();
  field("note").form!.requestSubmit();
  await until(() => expect(document.querySelector("[role=alertdialog][data-closed]")).toBeTruthy());
  await until(() => expect(document.activeElement).toBe(opener));
  await wait(100);
  expect(document.activeElement).toBe(opener);
});
