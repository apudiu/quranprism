// Form and Field with this app's errors; packages/ui tests the rest of them.
import { ApiError } from "@qp/api-client";
import { UnclearSaveError } from "@qp/app/save-errors";
import { UiProvider, type UiText } from "@qp/ui";
import { Field, Form, SubmitButton } from "@qp/ui/form";
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { ErrorNotice } from "~/components/ErrorNotice";
import { errorText } from "~/lib/errors";
import { until } from "~/lib/testing";
import { appTheme } from "~/lib/theme";

let dispose: () => void;
const root = document.body.appendChild(document.createElement("div"));
// No router around it, so no question on the way out: lib/ui.test.tsx has that.
const words = {
  required: "Fill this in.",
  quoted: (text) => `"${text}"`,
  changedTo: (value) => `Now ${value}.`,
} as UiText;
const show = (Content: () => ReturnType<typeof Form>) =>
  (dispose = render(
    () => (
      <UiProvider text={words} appTheme={appTheme} errorText={errorText}>
        <Content />
      </UiProvider>
    ),
    root,
  ));
const $ = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;

afterEach(() => {
  dispose?.();
});

const idle = { isPending: false, isBlocked: false, error: null };

it("tells the browser to keep nothing that was typed", () => {
  show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <Field name="name" label="Name" />
      <Field name="phone" label="Phone" autocomplete="tel" />
      <Field name="team" label="Team">
        {(control) => <select {...control} />}
      </Field>
      <Field name="reason" label="Reason">
        {(control) => <textarea {...control} />}
      </Field>
    </Form>
  ));
  expect($("form").getAttribute("autocomplete")).toBe("off");
  expect($("form").getAttribute("method")).toBe("post");
  const said = [...root.querySelectorAll("[name]")].map((c) => c.getAttribute("autocomplete"));
  expect(said).toEqual(["off", "tel", "off", "off"]);
});

it("lets the browser fill in a sign-in form", () => {
  show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false} autocomplete="on">
      <Field name="email" label="Email" autocomplete="username" />
      <Field name="nickname" label="Nickname" />
    </Form>
  ));
  expect($("form").getAttribute("autocomplete")).toBe("on");
  expect($("[name=email]").getAttribute("autocomplete")).toBe("username");
  expect($("[name=nickname]").hasAttribute("autocomplete")).toBe(false);
});

it("hands over the fields, and shows what the save is doing", async () => {
  const [save, setSave] = createSignal<Parameters<typeof Form>[0]["save"]>(idle);
  const onSubmit = vi.fn();
  show(() => (
    <Form record={{ id: "1" }} save={save()} onSubmit={onSubmit}>
      <Field name="email" label="Email" hint="At work" required />
      <SubmitButton>Save</SubmitButton>
    </Form>
  ));
  const input = $<HTMLInputElement>("input");
  const button = $<HTMLButtonElement>("button");
  input.value = "ann";
  $<HTMLFormElement>("form").requestSubmit();
  expect((onSubmit.mock.calls[0]![0] as FormData).get("email")).toBe("ann");
  expect(input.labels?.[0]?.textContent).toBe("Email");
  const described = () =>
    (input.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
  expect(described()).toEqual(["At work"]);
  expect(input.hasAttribute("aria-invalid")).toBe(false);

  setSave({ ...idle, isPending: true });
  await until(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
  expect(button.disabled).toBe(false);

  setSave({ ...idle, isBlocked: true });
  await until(() => expect(button.disabled).toBe(true));

  const problem = { errors: [{ location: "body.email", message: "not an address" }] };
  setSave({ ...idle, error: new ApiError(422, problem) });
  await until(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  expect(described()).toEqual(["not an address", "At work"]);
  expect(input.value).toBe("ann");
});

it("never takes away what was typed", async () => {
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal<unknown>(null);
  show(() => (
    <Form record={{ id: "1" }} save={{ ...idle, error: error() }} onSubmit={() => false}>
      <Field name="name" label="Name" defaultValue={name()} />
    </Form>
  ));
  const input = $<HTMLInputElement>("input");
  setName("Ann, as loaded");
  await until(() => expect(input.value).toBe("Ann, as loaded"));
  input.value = "being typed";
  const problem = { errors: [{ location: "body.name", message: "too short" }] };
  setError(new ApiError(422, problem));
  setName("Ann, loaded again");
  await until(() => expect(root.textContent).toContain("too short"));
  expect(input.defaultValue).toBe("Ann, loaded again");
  expect(input.value).toBe("being typed");
  expect(root.textContent).toContain('Now "Ann, loaded again".');
});

it("does not say that a save failed when nobody knows", () => {
  const error = new UnclearSaveError(new TypeError("Failed to fetch"));
  show(() => <ErrorNotice message="Could not add." error={error} />);
  expect(root.textContent).not.toContain("Could not add");
  expect(root.textContent).toContain("may have been saved");
});
