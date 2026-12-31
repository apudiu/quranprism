// Several ticks that are one field.
import { createSignal } from "solid-js";
import { expect, it, vi } from "vitest";

import { CheckboxGroup, Form, FormErrors, type FormSave } from "../../form";
import { describedBy, show, until } from "../../testing/render";

const OPTIONS = [
  { value: "member", label: "Member", disabled: true },
  { value: "admin", label: "Admin", hint: "Changes everything." },
  { value: "editor", label: "Editor" },
];
const box = (value: string) => document.querySelector<HTMLInputElement>(`[value="${value}"]`)!;
const send = () => document.querySelector("form")!.requestSubmit();

function open(save: FormSave = { isPending: false, isBlocked: false }) {
  const [record, setRecord] = createSignal({ id: "1", roles: ["member", "editor"] });
  const sent = vi.fn((fields: FormData) => fields.getAll("role_ids").length > 99);
  show(() => (
    <Form record={record()} save={save} onSubmit={sent}>
      <FormErrors />
      <CheckboxGroup
        name="role_ids"
        label="Roles"
        options={OPTIONS}
        defaultValue={record().roles}
      />
    </Form>
  ));
  return { sent, setRecord, last: () => sent.mock.calls.at(-1)![0].getAll("role_ids") };
}

it("sends each that is ticked, also one that nobody may take away", async () => {
  const { sent, last } = open();
  expect(["member", "admin", "editor"].map((v) => box(v).checked)).toEqual([true, false, true]);
  box("admin").click();
  send();
  await until(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(last()).toEqual(["admin", "editor", "member"]);
});

it("keeps what was ticked, and takes over what somebody else changed", async () => {
  const { sent, setRecord, last } = open();
  box("admin").click();
  setRecord({ id: "1", roles: ["member"] });
  await until(() => expect(box("editor").checked).toBe(false));
  expect(box("admin").checked).toBe(true);
  send();
  await until(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(last()).toEqual(["admin", "member"]);
});

it("is read out with what is said under its name", () => {
  show(() => (
    <Form record={{ id: "1" }} save={{ isPending: false, isBlocked: false }} onSubmit={() => false}>
      <CheckboxGroup name="role_ids" label="Roles" hint="Tick what they need." options={OPTIONS} />
    </Form>
  ));
  expect(describedBy(document.querySelector("fieldset")!)).toEqual(["Tick what they need."]);
});

it("says once what the API found wrong with them", async () => {
  const fields = [{ field: "role_ids", message: "Too much." }];
  open({ isPending: false, isBlocked: false, error: { code: "x", fields } });
  await until(() => expect(document.body.textContent).toContain("Too much."));
  expect(document.body.textContent.split("Too much.")).toHaveLength(2);
  expect(describedBy(document.querySelector("fieldset")!)).toEqual(["Too much."]);
});

it("asks for a tick in the words of the form", async () => {
  const sent = vi.fn(() => false);
  show(() => (
    <Form
      record={{ id: "1" }}
      save={{ isPending: false, isBlocked: false }}
      check={() => ({ role_ids: "Tick at least one." })}
      onSubmit={sent}
    >
      <CheckboxGroup name="role_ids" label="Roles" options={OPTIONS} required />
    </Form>
  ));
  send();
  await until(() =>
    expect(describedBy(document.querySelector("fieldset")!)).toEqual(["Tick at least one."]),
  );
  expect(sent).not.toHaveBeenCalled();
});
