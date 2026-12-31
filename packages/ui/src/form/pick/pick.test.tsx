// The lists to choose from: a few choices, one with a search, several.
import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";
import { expect, it, vi } from "vitest";

import { describedBy, press, show, type, until } from "../../testing/render";
import { Field, Form, Select, type FormSave } from "../../form";
import { ChooseSeveral, Combobox, SelectSeveral, type Choice } from "../inputs/index";

const idle: FormSave = { isPending: false, isBlocked: false, error: null };
const NAMES = [
  "Albanian",
  "Chinese",
  "Dutch",
  "French",
  "Frisian",
  "Persian",
  "Spanish",
  "Swahili",
  "Turkish",
];
const CHOICES: Choice[] = NAMES.map((label) => ({ value: label.toLowerCase(), label }));

const settle = () => new Promise((done) => setTimeout(done, 20));
const mouse = (el: Element, kind: string) =>
  el.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true }));
/** As a browser does it: a press that nobody holds back takes the focus with it. */
const click = async (el: Element): Promise<void> => {
  const pointer = (kind: string) =>
    el.dispatchEvent(
      new PointerEvent(kind, { bubbles: true, cancelable: true, pointerType: "mouse" }),
    );
  pointer("pointerdown");
  if (mouse(el, "mousedown")) {
    const to = el.closest<HTMLElement>("input, button:not([tabindex='-1'])");
    if (to) to.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  }
  pointer("pointerup");
  mouse(el, "mouseup");
  mouse(el, "click");
  await settle();
};
/** Once the focus has stayed where it is: on a slow machine an opening list takes it to the first entry twice. */
const focusRests = () =>
  new Promise<void>((done) => {
    const rests = () => {
      document.removeEventListener("focusin", moved);
      done();
    };
    let timer = setTimeout(rests, 400);
    const moved = () => {
      clearTimeout(timer);
      timer = setTimeout(rests, 400);
    };
    document.addEventListener("focusin", moved);
  });
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const offered = () => rows().map((row) => row.textContent);
const ticked = () =>
  rows()
    .filter((row) => row.getAttribute("aria-selected") === "true")
    .map((row) => row.textContent);
const marked = (input: Element) =>
  document.getElementById(input.getAttribute("aria-activedescendant") ?? "-")?.textContent;
const isOpen = (input: Element) => input.getAttribute("aria-expanded") === "true";

/** One field in a form, once its list has come. */
async function field(content: () => JSX.Element) {
  const onSubmit = vi.fn<(fields: FormData) => boolean>(() => false);
  const { $, named } = show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
      {content()}
    </Form>
  ));
  await until(() => expect(document.querySelector("[aria-haspopup=listbox]")).toBeTruthy());
  await settle();
  const form = $<HTMLFormElement>("form");
  return {
    $,
    named,
    form,
    input: () => $<HTMLInputElement>("input[role=combobox]"),
    /** What the form would send. */
    sent: () => new FormData(form).getAll("where"),
    write: async (text: string) => {
      const input = $<HTMLInputElement>("input[role=combobox]");
      input.focus();
      type(input, text);
      await settle();
    },
  };
}
const several = (more: { required?: boolean; start?: string[] } = {}) =>
  field(() => (
    <Field name="where" label="Where" required={more.required}>
      {(c) => (
        <SelectSeveral
          {...c}
          label="Where"
          placeholder="Choose languages"
          options={CHOICES}
          defaultValue={more.start}
        />
      )}
    </Field>
  ));
const single = (more: { required?: boolean; start?: string; few?: boolean } = {}) =>
  field(() => (
    <Field name="where" label="Where" required={more.required}>
      {(c) => (
        <Select
          {...c}
          placeholder="Choose one"
          options={more.few ? CHOICES.slice(0, 3) : CHOICES}
          defaultValue={more.start}
        />
      )}
    </Field>
  ));

it("several are ticked one after the other, and what is looked for stays", async () => {
  const { input, write, sent } = await several();
  expect(input().placeholder).toBe("Choose languages");
  await write("fr");
  expect(input().value).toBe("fr");
  expect(offered()).toEqual(["French", "Frisian"]);
  for (const row of [0, 1]) {
    await click(rows()[row]!);
    expect(input().value).toBe("fr");
    expect(offered()).toEqual(["French", "Frisian"]);
    expect(isOpen(input())).toBe(true);
    expect(document.activeElement).toBe(input());
  }
  expect(ticked()).toEqual(["French", "Frisian"]);
  expect(sent()).toEqual(["french", "frisian"]);
  // Once more takes it away again.
  await click(rows()[0]!);
  expect(sent()).toEqual(["frisian"]);
});

it("one that is chosen stands there by its name, more by their number, and a reader hears all", async () => {
  const { input } = await several({ start: ["spanish"] });
  expect(input().placeholder).toBe("Spanish");
  await click(input());
  await click(rows().find((row) => row.textContent === "Turkish")!);
  expect(input().placeholder).toBe("2 selected");
  expect(describedBy(input())).toContain("Spanish, Turkish");
});

it.each([3, 9])("without a label beside it, one of %i says its name itself", async (count) => {
  const { NativePick } = await import("./NativePick");
  const { $ } = show(() => (
    <NativePick aria-label="Where" options={CHOICES.slice(0, count)} start="" now="" />
  ));
  await until(() => expect($("select").getAttribute("aria-hidden")).toBe("true"));
  const control = $("input[role=combobox], button[aria-haspopup=listbox]");
  expect(control.getAttribute("aria-label")).toBe("Where");
});

it("the cross takes away what was typed first, and only then what is chosen", async () => {
  const { input, write, sent, named } = await several({ start: ["spanish", "turkish"] });
  await write("fr");
  await click(named("button", "Clear the search"));
  expect(input().value).toBe("");
  expect(sent()).toEqual(["spanish", "turkish"]);
  // It is looked at again: the list stays, with all of them and the chosen ones on top.
  expect(isOpen(input())).toBe(true);
  expect(offered()).toHaveLength(NAMES.length);
  expect(ticked()).toEqual(["Spanish", "Turkish"]);
  await click(named("button", "Clear: Where"));
  expect(sent()).toEqual([]);
  expect(input().placeholder).toBe("Choose languages");
  expect(document.activeElement).toBe(input());
  // And after that something can be chosen as before.
  await write("dut");
  press(input(), "Enter");
  await settle();
  expect(sent()).toEqual(["dutch"]);
});

it("several that are required have no cross that takes them all away", async () => {
  await several({ required: true, start: ["spanish", "turkish"] });
  expect(document.querySelector('[aria-label="Clear: Where"]')).toBeNull();
});

it("Discard brings several back and leaves the focus where it is", async () => {
  const { input, form, sent } = await several({ start: ["spanish", "turkish"] });
  await click(input());
  await click(rows().find((row) => row.textContent === "Chinese")!);
  expect(sent()).toHaveLength(3);
  input().blur();
  await settle();
  form.reset();
  await settle();
  expect(sent()).toEqual(["spanish", "turkish"]);
  expect(input().placeholder).toBe("2 selected");
  expect(document.activeElement).not.toBe(input());
});

it("Escape, and leaving the field, forget what was looked for among several", async () => {
  const { input, write, sent } = await several({ start: ["spanish"] });
  await write("fr");
  press(input(), "Escape");
  await settle();
  expect([isOpen(input()), input().value]).toEqual([false, ""]);
  await write("chi");
  input().blur();
  await settle();
  expect([isOpen(input()), input().value]).toEqual([false, ""]);
  expect(sent()).toEqual(["spanish"]);
});

it("Enter takes the first that is found, and nothing where nothing is", async () => {
  const { input, write, sent } = await single();
  await write("tu");
  expect(offered()).toEqual(["Turkish"]);
  expect(marked(input())).toBe("Turkish");
  press(input(), "Enter");
  await settle();
  expect([input().value, isOpen(input())]).toEqual(["Turkish", false]);
  await write("zq");
  press(input(), "Enter");
  await settle();
  // It is a list of fixed choices: what is no choice does not stay.
  expect(sent()).toEqual(["turkish"]);
});

it("the letters stay as they are typed while something is chosen", async () => {
  const { input, write, sent } = await single({ start: "spanish" });
  expect(input().value).toBe("Spanish");
  for (const text of ["d", "dy", "dut"]) {
    await write(text);
    expect(input().value).toBe(text);
  }
  await click(rows()[0]!);
  expect(input().value).toBe("Dutch");
  expect(sent()).toEqual(["dutch"]);
});

it("a choice stands there as a whole: the next letter takes its place", async () => {
  const { input, write, named } = await single({ start: "spanish" });
  const isWhole = () =>
    input().selectionStart === 0 && input().selectionEnd === input().value.length;
  await write("dut");
  await click(rows()[0]!);
  expect([input().value, isWhole()]).toEqual(["Dutch", true]);
  await write("fr");
  press(input(), "Escape");
  await settle();
  expect([input().value, isWhole()]).toEqual(["Dutch", true]);
  await write("fr");
  await click(named("button", "Clear the search"));
  expect([input().value, isWhole()]).toEqual(["Dutch", true]);
});

it("something is chosen again after the choice was taken away", async () => {
  const { input, sent, named } = await single({ start: "spanish" });
  for (const name of ["Chinese", "Spanish", "Turkish"]) {
    await click(named("button", "Clear: Where"));
    expect([input().value, sent()]).toEqual(["", [""]]);
    await click(input());
    await click(rows().find((row) => row.textContent === name)!);
    expect([input().value, sent()]).toEqual([name, [name.toLowerCase()]]);
  }
});

it("the arrow at the end opens the list of a field that nobody is in, and closes it", async () => {
  const { input, $ } = await single();
  const arrow = $("button[aria-haspopup=listbox]");
  await click(arrow);
  expect([isOpen(input()), document.activeElement === input()]).toEqual([true, true]);
  await click(arrow);
  expect(isOpen(input())).toBe(false);
});

it("a press beside the name is a press on the field", async () => {
  const who: Choice = { value: "7", label: "Rina Akter", detail: "rina@acme.test", isPerson: true };
  const { input, $ } = await field(() => (
    <Field name="where" label="Where">
      {(c) => <Combobox {...c} label="Where" choices={[who]} defaultChoice={who} />}
    </Field>
  ));
  await click($("[title='rina@acme.test']"));
  expect([isOpen(input()), document.activeElement === input()]).toEqual([true, true]);
});

it("an arrow key that comes before the answer still marks a row", async () => {
  let answer: (text: string) => void = () => undefined;
  const { createSignal } = await import("solid-js");
  const { input } = await field(() => {
    const [text, setText] = createSignal<string>();
    answer = setText;
    return (
      <Field name="where" label="Where">
        {(c) => (
          <Combobox
            {...c}
            label="Where"
            choices={CHOICES}
            choicesFor={text()}
            onSearch={() => undefined}
          />
        )}
      </Field>
    );
  });
  await click(input());
  press(input(), "ArrowDown");
  await settle();
  expect(marked(input())).toBeUndefined();
  answer("");
  await until(() => expect(marked(input())).toBe("Albanian"));
});

it("Enter chooses nobody by itself where the page looks for people", async () => {
  const { input, write, sent } = await field(() => (
    <Field name="where" label="Where">
      {(c) => (
        <Combobox
          {...c}
          label="Where"
          choices={CHOICES}
          choicesFor="s"
          onSearch={() => undefined}
        />
      )}
    </Field>
  ));
  await write("s");
  expect(offered().length).toBeGreaterThan(0);
  expect(marked(input())).toBeUndefined();
  press(input(), "Enter");
  await settle();
  expect(sent()).toEqual([""]);
});

it("a few choices need no search, and are a list like the others", async () => {
  const { $, sent } = await single({ few: true });
  expect(document.querySelector("input[role=combobox]")).toBeNull();
  const button = $("button[aria-haspopup=listbox]");
  expect(button.textContent).toBe("Choose one");
  button.focus();
  press(button, "ArrowDown");
  await until(() => expect(offered()).toEqual(["Choose one", "Albanian", "Chinese", "Dutch"]));
  // On an entry, not only in the list: a key before that goes to the first one.
  await until(() => expect(document.activeElement?.getAttribute("role")).toBe("option"));
  await focusRests();
  press(document.activeElement!, "ArrowDown");
  await until(() => expect(document.activeElement?.textContent).toBe("Albanian"));
  press(document.activeElement!, "Enter");
  await until(() => expect(sent()).toEqual(["albanian"]));
  await until(() => expect(button.textContent).toBe("Albanian"));
});

it("choosing one draws no row anew", async () => {
  const { input } = await several();
  await click(input());
  const before = rows();
  await click(before[2]!);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
});

it("several that are fixed stay as the record has them, whatever is cleared", async () => {
  const { sent, named, input } = await field(() => (
    <Field name="where" label="Where">
      {(c) => (
        <SelectSeveral
          {...c}
          label="Where"
          options={CHOICES.map((one) => ({ ...one, disabled: one.value === "spanish" }))}
          defaultValue={["spanish", "turkish"]}
        />
      )}
    </Field>
  ));
  await click(named("button", "Clear: Where"));
  expect(sent()).toEqual(["spanish"]);
  expect(input().placeholder).toBe("Spanish");
});

it("a few are ticked on the page and many in a list, and the form gets the same of both", async () => {
  for (const count of [7, 8]) {
    const onSubmit = vi.fn<(fields: FormData) => boolean>(() => false);
    const { root, $ } = show(() => (
      <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
        <ChooseSeveral
          name={`where${count}`}
          label="Where"
          options={CHOICES.slice(0, count)}
          defaultValue={["chinese", "dutch"]}
        />
      </Form>
    ));
    expect(root.querySelectorAll("input[type=checkbox]")).toHaveLength(count === 7 ? 7 : 0);
    expect(new FormData(root.querySelector("form")!).getAll(`where${count}`)).toEqual([
      "chinese",
      "dutch",
    ]);
    expect($(`[name=where${count}]`)).toBeTruthy();
  }
});

it("a reader hears how many are found once the typing pauses, and nothing of a closed list", async () => {
  const t = await single();
  const heard: string[] = [];
  const line = t.$("form [role=status].sr-only");
  const watch = new MutationObserver(() => {
    heard.push(line.textContent);
  });
  watch.observe(line, { childList: true, characterData: true, subtree: true });
  for (const text of ["s", "sw", "swa"]) await t.write(text);
  await until(() => expect(line.textContent).toBe("1 choices"));
  await t.write("xyz");
  await until(() => expect(line.textContent).toBe("No one matches."));
  expect(heard).toEqual(["1 choices", "No one matches."]);
  press(t.input(), "Escape");
  await until(() => expect(line.textContent).toBe(""));
  watch.disconnect();
});

/** A list whose choices arrive later, and a field beside it. */
async function late() {
  const [options, setOptions] = createSignal(CHOICES.slice(0, 3));
  const it = await field(() => (
    <>
      <Field name="where" label="Where">
        {(c) => <Select {...c} options={options()} defaultValue="spanish" defaultLabel="Spanish" />}
      </Field>
      <Field name="other" label="Other" />
    </>
  ));
  return {
    ...it,
    few: () => it.$<HTMLButtonElement>("button[aria-haspopup=listbox]"),
    arrive: async () => {
      setOptions(CHOICES);
      await settle();
    },
  };
}

it("a list that grows does not take the focus from another field", async () => {
  const { $, few, input, arrive } = await late();
  few().focus();
  const other = $<HTMLInputElement>("input[name=other]");
  other.focus();
  await arrive();
  expect(input().value).toBe("Spanish");
  expect(document.activeElement).toBe(other);
});

it("a list that grows while somebody is in it keeps them there", async () => {
  const { few, input, arrive } = await late();
  few().focus();
  await arrive();
  expect(document.activeElement).toBe(input());
});

it("an open list stays open when it grows, and has a search from the next time on", async () => {
  const { few, input, sent, arrive } = await late();
  await click(few());
  await arrive();
  expect(isOpen(few())).toBe(true);
  expect(offered()).toEqual(NAMES);
  const last = rows().at(-1)!;
  last.focus();
  for (const kind of ["keydown", "keyup"]) {
    last.dispatchEvent(new KeyboardEvent(kind, { key: "Enter", bubbles: true, cancelable: true }));
  }
  await settle();
  expect(sent()).toEqual(["turkish"]);
  expect(input().value).toBe("Turkish");
  expect(document.activeElement).toBe(input());
});

it("nothing opens in a fieldset that is off", async () => {
  const { input, $ } = await field(() => (
    <fieldset disabled>
      <Field name="where" label="Where">
        {(c) => <Select {...c} options={CHOICES} defaultValue="spanish" />}
      </Field>
      <Field name="how" label="How">
        {(c) => <Select {...c} options={CHOICES.slice(0, 3)} defaultValue="chinese" />}
      </Field>
    </fieldset>
  ));
  await click(input().parentElement!);
  expect(isOpen(input())).toBe(false);
  await click($("button[aria-haspopup=listbox] span"));
  expect(isOpen($("button[aria-haspopup=listbox]"))).toBe(false);
});

it("all of several are sent where the field is off", async () => {
  const onSubmit = vi.fn<(fields: FormData) => boolean>(() => false);
  const { $ } = show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
      <Field name="where" label="Where" disabled>
        {(c) => (
          <SelectSeveral
            {...c}
            label="Where"
            options={CHOICES}
            defaultValue={["spanish", "turkish"]}
          />
        )}
      </Field>
      <Field name="none" label="None" disabled>
        {(c) => <SelectSeveral {...c} label="None" options={CHOICES} />}
      </Field>
    </Form>
  ));
  await until(() => expect(document.querySelector("[aria-haspopup=listbox]")).toBeTruthy());
  $<HTMLFormElement>("form").requestSubmit();
  await until(() => expect(onSubmit).toHaveBeenCalled());
  const fields = onSubmit.mock.calls[0]![0];
  expect(fields.getAll("where")).toEqual(["spanish", "turkish"]);
  expect(fields.getAll("none")).toEqual([]);
});

it("what is missing is marked on a list of a few", async () => {
  const { $, form } = await single({ required: true, few: true });
  form.requestSubmit();
  await settle();
  expect($("button[aria-haspopup=listbox]").getAttribute("aria-invalid")).toBe("true");
});

it("what is missing stays marked while something is only looked for", async () => {
  const { form, input, write } = await several({ required: true });
  form.requestSubmit();
  await settle();
  await write("tur");
  // The browser's own word on leaving the field.
  input().dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  expect(input().getAttribute("aria-invalid")).toBe("true");
});

it("taking what is chosen already leaves no row marked", async () => {
  const { input } = await single({ start: "spanish" });
  input().focus();
  press(input(), "ArrowDown");
  await settle();
  expect(marked(input())).toBe("Spanish");
  press(input(), "Enter");
  await settle();
  expect(isOpen(input())).toBe(false);
  expect(input().hasAttribute("aria-activedescendant")).toBe(false);
});
