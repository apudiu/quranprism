import { createSignal, flush } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  Checkbox,
  CheckboxGroup,
  Field,
  Form,
  FormErrors,
  PasswordInput,
  RadioGroup,
  SaveBar,
  Segmented,
  Select,
  SubmitButton,
  Switch,
  TextArea,
  dropUnsaved,
  type FormSave,
} from "../../form";
import { describedBy, show, type, until } from "../../testing/render";

type FormProps = Parameters<typeof Form>[0];

const idle: FormSave = { isPending: false, isBlocked: false, error: null };
const refused = (...fields: { field: string; message: string }[]) => ({ code: "invalid", fields });

function form(content: () => FormProps["children"], props: Partial<FormProps> = {}) {
  const onSubmit = vi.fn<(fields: FormData) => boolean | Promise<boolean>>(() => false);
  const shown = show(
    () => (
      <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit} {...props}>
        {content()}
      </Form>
    ),
    { errorText: (error) => (error as { detail?: string }).detail ?? "Went wrong." },
  );
  const el = shown.$<HTMLFormElement>("form");
  return {
    ...shown,
    form: el,
    onSubmit,
    input: (name: string) => shown.$<HTMLInputElement>(`[name="${name}"]`),
    send: () => el.requestSubmit(),
    isUnsaved: () => el.hasAttribute("data-unsaved"),
    sent: () => Object.fromEntries(onSubmit.mock.calls.at(-1)![0]),
  };
}

it("marks the required fields, not the others", () => {
  const { input } = form(() => (
    <>
      <Field name="name" label="Name" required />
      <Field name="phone" label="Phone" />
    </>
  ));
  expect(input("name").labels![0]!.className).toContain("is-required");
  expect(input("name").labels![0]!.textContent).toBe("Name");
  expect(input("name").required).toBe(true);
  expect(input("phone").labels![0]!.className).not.toContain("is-required");
});

it("takes blanks for no reason, in the words of the form if it has some", async () => {
  const reason = (name: string) => (
    <Field name={name} label={name} required>
      {(control) => <TextArea {...control} />}
    </Field>
  );
  const { input, send, onSubmit, sent } = form(
    () => (
      <>
        {reason("one")}
        {reason("two")}
      </>
    ),
    {
      check: (f) => ({ one: undefined, two: String(f.get("two")).trim() ? undefined : "Say why." }),
    },
  );
  type(input("one"), "   ");
  type(input("two"), "  ");
  send();
  await until(() => expect(describedBy(input("one"))).toEqual(["Fill this in."]));
  expect(describedBy(input("two"))).toEqual(["Say why."]);
  expect(onSubmit).not.toHaveBeenCalled();
  type(input("one"), "Moved");
  type(input("two"), "Married");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(sent()).toEqual({ one: "Moved", two: "Married" });
});

it("finds mistakes before it sends, all at once, and goes to the first", async () => {
  const { input, send, onSubmit, $ } = form(
    () => (
      <>
        <FormErrors />
        <Field name="name" label="Name" required />
        <Field name="email" label="Email" type="email" required />
        <Field name="end" label="Last day" />
      </>
    ),
    { check: (f) => ({ end: f.get("end") === "1" ? "Before the first day." : undefined }) },
  );
  type(input("email"), "rina");
  type(input("end"), "1");
  send();
  await until(() => expect(describedBy(input("name"))).toEqual(["Fill this in."]));
  expect(describedBy(input("email"))).toEqual(["Not an email address."]);
  expect(describedBy(input("end"))).toEqual(["Before the first day."]);
  expect(onSubmit).not.toHaveBeenCalled();
  await until(() => expect(document.activeElement).toBe(input("name")));
  const summary = $("[role=alert]");
  expect(summary.textContent).toContain("3 things to correct");
  // From the summary to the field.
  [...summary.querySelectorAll("button")].find((b) => b.textContent === "Last day")!.click();
  expect(document.activeElement).toBe(input("end"));

  type(input("name"), "Rina");
  type(input("email"), "rina@acme.test");
  type(input("end"), "");
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  await until(() => expect(document.querySelector("[role=alert]")).toBeNull());
});

it("puts what the API said under the fields, and goes to the first", async () => {
  const [error, setError] = createSignal<unknown>(null);
  const { input, root } = form(
    () => (
      <>
        <FormErrors />
        <Field name="name" label="Name" />
        <Field name="basic" label="Basic" />
      </>
    ),
    {
      get save() {
        return { ...idle, error: error() };
      },
    },
  );
  setError(refused({ field: "basic.value", message: "Too low." }));
  await until(() => expect(describedBy(input("basic"))).toEqual(["Too low."]));
  expect(document.activeElement).toBe(input("basic"));
  // One mistake, which is under its field: no summary.
  expect(root.querySelector("[role=alert]")).toBeNull();

  setError({ code: "own_record", fields: [], detail: "Someone else has to do it." });
  await until(() =>
    expect(root.querySelector("[role=alert]")?.textContent).toBe("Someone else has to do it."),
  );
});

it("never shows the API's words for a field the form does not have, and says so to the builder", async () => {
  const reported = vi.fn();
  vi.stubGlobal("reportError", reported);
  onTestFinished(() => void vi.unstubAllGlobals());
  const [error, setError] = createSignal<unknown>(null);
  const { input, root } = form(
    () => (
      <>
        <FormErrors />
        <Field name="playlist" label="Playlist" />
      </>
    ),
    {
      get save() {
        return { ...idle, error: error() };
      },
      codes: { several: { field: "playlist", text: "Say which one." } },
    },
  );
  const alert = () => root.querySelector("[role=alert]")?.textContent;
  const stray = { field: "playlist_slug", message: "specify playlist_slug" };

  setError(refused(stray));
  await until(() => expect(alert()).toBe("Went wrong."));
  await until(() => expect(reported).toHaveBeenCalledOnce());
  expect(String(reported.mock.calls[0]![0])).toContain('"playlist_slug" (specify playlist_slug)');
  expect(String(reported.mock.calls[0]![0])).toContain('It has "playlist"');

  // Beside one that the form has.
  setError(refused(stray, { field: "playlist", message: "Too long." }));
  await until(() => expect(describedBy(input("playlist"))).toEqual(["Too long."]));
  expect(alert()).toContain("Went wrong.");

  // The screen has words for it: that is all there is to say.
  setError({ ...refused(stray), code: "several" });
  await until(() => expect(describedBy(input("playlist"))).toEqual(["Say which one."]));
  expect(alert()).toBeUndefined();
  expect(root.textContent).not.toContain("playlist_slug");
});

it("has nothing to say to the builder about a mistake in all of it that the screen has words for", async () => {
  const reported = vi.fn();
  vi.stubGlobal("reportError", reported);
  onTestFinished(() => void vi.unstubAllGlobals());
  const [error, setError] = createSignal<unknown>(null);
  const { root } = form(() => <FormErrors />, {
    get save() {
      return { ...idle, error: error() };
    },
    codes: { invalid: "It does not add up." },
  });
  setError(refused({ field: "body", message: "x" }));
  await until(() =>
    expect(root.querySelector("[role=alert]")?.textContent).toBe("It does not add up."),
  );
  await new Promise((r) => setTimeout(r, 20));
  setError(refused({ field: "", message: "3 days are left" }));
  await new Promise((r) => setTimeout(r, 20));
  expect(reported).not.toHaveBeenCalled();
  setError({ ...refused({ field: "body", message: "x" }), code: "unheard_of" });
  await until(() => expect(reported).toHaveBeenCalledOnce());
});

it("gives a code the screen's words, under the field they concern", async () => {
  const { input, root } = form(
    () => (
      <>
        <FormErrors />
        <Field name="reciter_code" label="Code" />
      </>
    ),
    {
      save: { ...idle, error: { code: "code_taken", fields: [] } },
      codes: { code_taken: { field: "reciter_code", text: "Somebody has this code." } },
    },
  );
  await until(() =>
    expect(describedBy(input("reciter_code"))).toEqual(["Somebody has this code."]),
  );
  expect(root.querySelector("[role=alert]")).toBeNull();
});

const leaving = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

it("knows what is typed and not saved, whenever the record loads", async () => {
  const [name, setName] = createSignal("");
  const {
    input,
    form: el,
    isUnsaved,
  } = form(() => (
    <>
      <Field name="name" label="Name" defaultValue={name()} />
      <Field name="kind" label="Kind">
        {(c) => (
          <Select
            {...c}
            options={[
              { value: "a", label: "A" },
              { value: "b", label: "B" },
            ]}
            defaultValue="b"
          />
        )}
      </Field>
      <Checkbox name="offline" label="Works offline" defaultChecked />
    </>
  ));
  setName("Rina");
  await until(() => expect(input("name").value).toBe("Rina"));
  expect(isUnsaved()).toBe(false);
  expect(leaving()).toBe(false);

  type(input("name"), "Rina Akter");
  await until(() => expect(isUnsaved()).toBe(true));
  expect(leaving()).toBe(true);
  // Typed back: there is nothing to lose.
  type(input("name"), "Rina");
  await until(() => expect(isUnsaved()).toBe(false));

  input("offline").click();
  await until(() => expect(isUnsaved()).toBe(true));
  el.reset();
  await until(() => expect(isUnsaved()).toBe(false));
  expect(input("offline").checked).toBe(true);
  expect(leaving()).toBe(false);
});

it("counts as saved what was sent, not what was typed meanwhile", async () => {
  let answer!: (ok: boolean) => void;
  const { input, send, isUnsaved } = form(
    () => (
      <>
        <Field name="name" label="Name" defaultValue="Rina" />
        <Field name="phone" label="Phone" />
      </>
    ),
    { onSubmit: () => new Promise((resolve) => (answer = resolve)) },
  );
  type(input("name"), "Rina Akter");
  await until(() => expect(isUnsaved()).toBe(true));
  send();
  type(input("phone"), "017");
  answer(true);
  await new Promise((r) => setTimeout(r));
  expect(input("name").value).toBe("Rina Akter");
  expect(input("phone").value).toBe("017");
  expect(isUnsaved()).toBe(true);

  send();
  answer(true);
  await until(() => expect(isUnsaved()).toBe(false));
  expect(input("phone").value).toBe("017");
});

it("keeps everything when the save failed", async () => {
  const { input, send, isUnsaved } = form(() => <Field name="name" label="Name" />, {
    onSubmit: () => Promise.resolve(false),
  });
  type(input("name"), "Rina");
  send();
  await new Promise((r) => setTimeout(r));
  expect(isUnsaved()).toBe(true);
});

it("does not hold up an account that is leaving", async () => {
  const { input, isUnsaved } = form(() => <Field name="name" label="Name" />);
  type(input("name"), "Rina");
  await until(() => expect(isUnsaved()).toBe(true));
  dropUnsaved(true);
  expect(leaving()).toBe(false);
  dropUnsaved(false);
  expect(leaving()).toBe(true);
});

it("asks before the app goes to another page, with Stay first", async () => {
  let guard!: { isUnsaved: () => boolean; ask: (leave: () => void) => void };
  const { $, named } = show(
    () => (
      <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
        <Field name="name" label="Name" />
      </Form>
    ),
    { guardLeave: (isUnsaved, ask) => (guard = { isUnsaved, ask }) },
  );
  expect(guard.isUnsaved()).toBe(false);
  type($<HTMLInputElement>("[name=name]"), "Rina");
  await until(() => expect(guard.isUnsaved()).toBe(true));
  const leave = vi.fn();
  guard.ask(leave);
  await until(() => expect(document.activeElement).toBe(named("button", "Stay")));
  named("button", "Stay").click();
  await until(() => expect(document.querySelector("[role=alertdialog]")).toBeNull());
  expect(leave).not.toHaveBeenCalled();

  guard.ask(leave);
  await until(() => named("button", "Leave"));
  named("button", "Leave").click();
  await until(() => expect(leave).toHaveBeenCalledOnce());
});

it("sends what the plain controls hold", async () => {
  const chosen = vi.fn();
  const { input, send, sent, $, named } = form(() => (
    <>
      <Field name="kind" label="Kind" required>
        {(c) => (
          <Select {...c} placeholder="Choose" options={[{ value: "short", label: "Short" }]} />
        )}
      </Field>
      <Field name="note" label="Note">
        {(c) => <TextArea {...c} />}
      </Field>
      <RadioGroup
        name="half"
        label="Which half"
        options={[
          { value: "am", label: "Morning" },
          { value: "pm", label: "Afternoon" },
        ]}
        onChange={chosen}
        required
      />
      <Segmented
        name="unit"
        label="Unit"
        options={[
          { value: "day", label: "Days" },
          { value: "hour", label: "Hours" },
        ]}
        defaultValue="day"
      />
      <Checkbox name="sure" label="I am sure" required />
    </>
  ));
  send();
  await until(() => expect(describedBy(input("kind"))).toEqual(["Choose one."]));
  const group = $("fieldset");
  expect(group.getAttribute("role")).toBe("radiogroup");
  expect(group.querySelector("legend")!.textContent).toBe("Which half");
  expect(describedBy(group)).toEqual(["Choose one."]);
  expect(describedBy(input("sure"))).toEqual(["Tick this."]);

  input("kind").value = "short";
  named<HTMLLabelElement>("label", "Afternoon").click();
  expect(chosen).toHaveBeenCalledWith("pm");
  input("sure").click();
  send();
  await until(() =>
    expect(sent()).toEqual({ kind: "short", note: "", half: "pm", unit: "day", sure: "on" }),
  );
});

it("lets a person look at a password", async () => {
  const { input, named } = form(() => (
    <Field name="password" label="Password" required autocomplete="current-password">
      {(c) => <PasswordInput {...c} />}
    </Field>
  ));
  expect(input("password").type).toBe("password");
  // Also in a page from right to left: what is typed keeps its order, and begins where the text does.
  expect(input("password").dir).toBe("ltr");
  expect(input("password").className).toContain("from-page-edge");
  expect(input("password").autocomplete).toBe("current-password");
  type(input("password"), "hunter2");
  named("button", "Show").click();
  await until(() => expect(input("password").type).toBe("text"));
  expect(input("password").value).toBe("hunter2");
  named("button", "Hide");
});

it("offers to save once there is something to save", async () => {
  const { input, isUnsaved, named, $ } = form(() => (
    <>
      <Field name="name" label="Name" defaultValue="Rina" />
      <SaveBar />
    </>
  ));
  // Its line is there from the start, or a screen reader would miss the first change.
  const line = $("form [role=status]");
  const save = named("button", "Save");
  expect(line.textContent).toBe("");
  expect(save.className).toContain("invisible");
  type(input("name"), "Rina Akter");
  await until(() => expect(save.className).not.toContain("invisible"));
  expect(line.textContent).toBe("Unsaved changes");
  named("button", "Discard").focus();
  named("button", "Discard").click();
  await until(() => expect(input("name").value).toBe("Rina"));
  await until(() => expect(isUnsaved()).toBe(false));
  expect(line.textContent).toBe("Changes discarded");
  // The button is gone: the line has the focus, not the page.
  expect(document.activeElement).toBe(line);
});

it("a switch turns at once, and goes back when it was not saved", async () => {
  const [on, setOn] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();
  const onChange = vi.fn(() => setBusy(true));
  const { $, root } = show(() => (
    <Switch
      label="Late notice"
      checked={on()}
      busy={busy()}
      problem={problem()}
      onChange={onChange}
    />
  ));
  const input = $<HTMLInputElement>("[role=switch]");
  input.click();
  await until(() => expect(input.getAttribute("aria-busy")).toBe("true"));
  expect(onChange).toHaveBeenLastCalledWith(true);
  expect(input.checked).toBe(true);
  expect(input.disabled).toBe(false);
  // Refused.
  setBusy(false);
  setProblem("Not saved.");
  await until(() => expect(input.checked).toBe(false));
  expect(root.textContent).toContain("Not saved.");
  // Pressed again, and saved.
  setProblem(undefined);
  input.click();
  await until(() => expect(input.checked).toBe(true));
  setOn(true);
  setBusy(false);
  await until(() => expect(input.getAttribute("aria-busy")).toBeNull());
  expect(input.checked).toBe(true);
  // What it was pressed for last does not come back when something else is saved.
  setOn(false);
  await until(() => expect(input.checked).toBe(false));
  setBusy(true);
  await until(() => expect(input.getAttribute("aria-busy")).toBe("true"));
  expect(input.checked).toBe(false);
});

it("a switch without busy turns when what is saved changes", async () => {
  const [on, setOn] = createSignal<boolean>();
  const onChange = vi.fn();
  const { $ } = show(() => <Switch label="Late notice" checked={on()} onChange={onChange} />);
  const input = $<HTMLInputElement>("[role=switch]");
  expect(input.disabled).toBe(true);
  setOn(false);
  await until(() => expect(input.disabled).toBe(false));
  input.click();
  expect(onChange).toHaveBeenCalledWith(true);
  expect(input.checked).toBe(false);
  setOn(true);
  await until(() => expect(input.checked).toBe(true));
});

it("a switch that is being saved is not pressed again", async () => {
  const onChange = vi.fn();
  const { $ } = show(() => <Switch label="Late notice" checked busy onChange={onChange} />);
  const input = $<HTMLInputElement>("[role=switch]");
  input.click();
  expect(onChange).not.toHaveBeenCalled();
  expect(input.checked).toBe(true);
});

it("does not send again while it is sending", async () => {
  const { send, onSubmit, $ } = form(
    () => (
      <>
        <Field name="name" label="Name" />
        <SubmitButton>Save</SubmitButton>
      </>
    ),
    { save: { ...idle, isPending: true } },
  );
  $("button").click();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(send).toBeTruthy();
});

it("tells the page at once what is ticked", () => {
  const told = vi.fn();
  const { root } = form(() => <Checkbox name="offline" label="Works offline" onChange={told} />);
  const box = root.querySelector<HTMLInputElement>("[name=offline]")!;
  box.click();
  box.click();
  expect(told.mock.calls).toEqual([[true], [false]]);
});

it("sends what is ticked of several boxes under one name, and says under all of them what is wrong", async () => {
  const [error, setError] = createSignal<unknown>(null);
  const {
    root,
    form: el,
    send,
    onSubmit,
  } = form(
    () => (
      <>
        <CheckboxGroup
          name="skills"
          label="Skills"
          required
          defaultValue={["b"]}
          options={[
            { value: "a", label: "Sewing" },
            { value: "b", label: "Cutting" },
          ]}
        />
        <Field name="name" label="Name" />
      </>
    ),
    {
      get save() {
        return { ...idle, error: error() };
      },
    },
  );
  const [sewing, cutting] = root.querySelectorAll<HTMLInputElement>("[name=skills]");
  const group = root.querySelector("fieldset")!;
  expect(group.getAttribute("role")).toBe("group");
  expect([sewing!.checked, cutting!.checked]).toEqual([false, true]);
  const skills = (): FormDataEntryValue[] => onSubmit.mock.calls.at(-1)![0].getAll("skills");
  sewing!.click();
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(skills()).toEqual(["a", "b"]);
  expect(el.hasAttribute("data-unsaved")).toBe(true);

  sewing!.click();
  cutting!.click();
  send();
  await until(() => expect(group.textContent).toContain("Fill this in."));
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(sewing);
  // What was said no longer holds once one of them is ticked.
  sewing!.click();
  await until(() => expect(group.textContent).not.toContain("Fill this in."));
  send();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(2));
  setError(refused({ field: "skills", message: "Not offered." }));
  await until(() => expect(group.textContent).toContain("Not offered."));
  expect(describedBy(group)).toEqual(["Not offered."]);
});

it("tells what cannot be right when the field is left, and what is empty only when it is sent", async () => {
  const {
    input,
    form: el,
    send,
  } = form(() => (
    <>
      <Field name="name" label="Name" required />
      <Field name="email" label="Email" type="email" hint="Of the publisher." />
    </>
  ));
  const said = () => [...el.querySelectorAll("[id$=-problem]")].map((e) => e.textContent);
  input("name").focus();
  input("email").focus();
  input("email").value = "abc";
  input("email").dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
  expect(said()).toEqual([]);
  input("name").focus();
  await until(() => expect(said()).toHaveLength(1));
  const field = input("email").closest("[data-field]")!;
  // The reason comes right under the field, before the hint.
  expect([...field.querySelectorAll("p")].map((e) => e.id.replace(/.*-/, ""))).toEqual([
    "problem",
    "hint",
  ]);
  expect(field.querySelector("p svg")).toBeTruthy();
  input("email").value = "abc@acme.test";
  input("email").dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
  expect(said()).toEqual([]);
  send();
  await until(() => expect(said()).toEqual(["Fill this in."]));
});

/** A form with an email address, a button in the same field, and a field that can go. */
function emailForm() {
  const [has, setHas] = createSignal(true);
  const shown = form(() => (
    <>
      <Field name="name" label="Name" />
      {has() && (
        <Field name="email" label="Email">
          {(control) => (
            <>
              <input {...control} type="email" />
              <button type="button">Look up</button>
            </>
          )}
        </Field>
      )}
    </>
  ));
  const said = () => [...shown.form.querySelectorAll("[id$=-problem]")].map((e) => e.textContent);
  const write = (value: string) => {
    shown.input("email").focus();
    shown.input("email").value = value;
    shown.input("email").dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
  };
  return { ...shown, setHas, said, write };
}

it("tells it as well when the field is left from its own button, and not on the way there", async () => {
  const { input, $, said, write } = emailForm();
  write("abc");
  $<HTMLButtonElement>("[data-field=email] button").focus();
  flush();
  expect(said()).toEqual([]);
  input("name").focus();
  await until(() => expect(said()).toHaveLength(1));
});

it("says nothing about what was typed before the form was put back", async () => {
  const { input, form: el } = form(() => (
    <>
      <Field name="name" label="Name" />
      <Field name="days" label="Days" defaultValue="30" />
    </>
  ));
  input("days").focus();
  input("days").value = "abc";
  input("days").dispatchEvent(new InputEvent("input", { bubbles: true }));
  // A number box judges itself in an effect, so for a moment this stands beside the old value.
  input("days").setCustomValidity("Enter a number.");
  // The mouse is down on the button that puts it back, so the word waits for the click.
  const next = input("name");
  const query = vi.spyOn(document, "querySelector").mockReturnValue(el);
  next.focus();
  query.mockRestore();
  document.dispatchEvent(new MouseEvent("click"));
  el.reset();
  await new Promise((done) => setTimeout(done, 50));
  flush();
  expect(input("days").value).toBe("30");
  expect(el.querySelectorAll("[id$=-problem]")).toHaveLength(0);
});

it("does not say it again on a field that went and came back", async () => {
  const { input, setHas, said, write } = emailForm();
  write("abc");
  input("name").focus();
  await until(() => expect(said()).toHaveLength(1));
  setHas(false);
  flush();
  setHas(true);
  flush();
  expect(said()).toEqual([]);
});

it("takes it back when another field makes it right", async () => {
  const { input, said, write } = emailForm();
  write("a@b.test");
  input("email").setCustomValidity("Not with this name.");
  input("name").focus();
  await until(() => expect(said()).toEqual(["Not with this name."]));
  input("email").setCustomValidity("");
  input("name").value = "B";
  input("name").dispatchEvent(new InputEvent("input", { bubbles: true }));
  await until(() => expect(said()).toEqual([]));
});
