// The page policy refuses style="…" in what the server sends, and says so only
// in the browser's console. So no part may write one.
import { renderToString, type JSX } from "@solidjs/web";
import { expect, it } from "vitest";

import { Stepper } from "./calendar";
import { DataProvider, DataTable, DiffList, FilterBar, type Column } from "./data";
import { EmptyState, ErrorState, NotReady, SkeletonLines } from "./feedback";
import {
  Checkbox,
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
} from "./form";
import {
  Combobox,
  DateInput,
  DateRangeInput,
  InputProvider,
  MonthInput,
  NumberInput,
  TimeInput,
} from "./form/inputs";
import {
  Badge,
  Button,
  DateText,
  Definition,
  DefinitionList,
  PageHeader,
  PersonName,
  Section,
  TabLinks,
  TimeText,
} from "./foundation";
import { Bell } from "./icons";
import { Confirm, Dialog, Menu, Popover, Sheet, Tabs, Toaster, Tooltip } from "./overlay";
import { UiProvider } from "./provider";
import { dataWords } from "./testing/data-words";
import { inputWords } from "./testing/input-words";
import { AppTheme } from "./theme";
import { words } from "./testing/words";

// From the start, as Solid says it only once, and not a spy, which is cleared after
// every test.
const said: string[] = [];
const { warn } = console;
console.warn = (...parts: unknown[]) => {
  said.push(parts.map(String).join(" "));
  warn(...parts);
};

const html = (Content: () => JSX.Element): string =>
  renderToString(() => (
    <UiProvider text={words} appTheme={new AppTheme("test")} errorText={() => "Went wrong."}>
      <Content />
    </UiProvider>
  ));

const nothing = () => undefined;
interface Person {
  id: string;
  name: string;
}
const columns: Column<Person>[] = [
  { id: "name", header: "Name", phone: "title", canSort: true, cell: (row) => row().name },
  { id: "id", header: "Code", phone: "side", align: "end", cell: (row) => row().id },
];
const list = {
  label: "Reciters",
  columns,
  rowKey: (p: Person) => p.id,
  rowName: (p: Person) => p.name,
  selection: { keys: new Set<string>(), onChange: nothing, actions: () => "Publish" },
};
const idle = { isPending: false, isBlocked: true, error: null };
const options = [{ value: "a", label: "A" }];

const parts: Record<string, () => JSX.Element> = {
  foundation: () => (
    <>
      <PageHeader
        heading="December 2026"
        back={{ href: "/", label: "Reciters" }}
        actions={[{ label: "Lock", icon: Bell }, { label: "Delete" }]}
      />
      <Section title="Plays">
        <DefinitionList>
          <Definition label="Net">{undefined}</Definition>
          <Definition label="Owner">
            <PersonName name="Rina" href="/people/1" />
          </Definition>
        </DefinitionList>
      </Section>
      <Badge tone="attn">Late</Badge>
      <Button busy>Save</Button>
      <DateText value="2026-12-05" />
      <TimeText value="2026-12-05T03:00:00Z" />
      <PersonName name="Rina" />
      <TabLinks label="Reciter" items={[{ label: "Plays", href: "/" }]} current="/" />
    </>
  ),
  feedback: () => (
    <>
      <SkeletonLines count={2} />
      <EmptyState text="Nobody" />
      <ErrorState error="x" onRetry={nothing} />
      <NotReady text="Wait" />
    </>
  ),
  form: () => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <FormErrors />
      <Field name="a" label="A" />
      <Field name="c" label="C">
        {(c) => <Select {...c} options={options} defaultValue="a" />}
      </Field>
      <Field name="d" label="D">
        {(c) => <TextArea {...c} />}
      </Field>
      <Field name="e" label="E">
        {(c) => <PasswordInput {...c} />}
      </Field>
      <Checkbox name="f" label="F" />
      <RadioGroup name="g" label="G" options={options} />
      <Segmented name="h" label="H" options={options} />
      <Switch label="I" checked onChange={nothing} />
      <SubmitButton>Save</SubmitButton>
      <SaveBar />
    </Form>
  ),
  data: () => (
    <DataProvider text={dataWords}>
      <FilterBar
        label="Find"
        search={{ label: "Name", value: "", onSearch: nothing }}
        filters={[{ id: "a", label: "Language", any: "All", options, value: "a" }]}
        onClear={nothing}
      />
      <DataTable {...list} rows={[{ id: "1", name: "Rina" }]} />
      <DiffList
        label="Changes"
        changes={[{ id: "a", label: "Name", before: "Rina", after: null }]}
      />
    </DataProvider>
  ),
  inputs: () => (
    <InputProvider text={inputWords} today="2026-12-23">
      <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
        <Field name="a" label="A">
          {(c) => <DateInput {...c} defaultValue="2026-12-05" />}
        </Field>
        <DateRangeInput from={{ name: "b", label: "B" }} to={{ name: "c", label: "C" }} />
        <Field name="d" label="D">
          {(c) => <TimeInput {...c} defaultValue="21:30" />}
        </Field>
        <Field name="e" label="E">
          {(c) => <NumberInput {...c} unit="days" />}
        </Field>
        <Field name="f" label="F">
          {(c) => (
            <Combobox
              {...c}
              label="F"
              choices={options}
              defaultChoice={{ value: "9", label: "Rina" }}
            />
          )}
        </Field>
      </Form>
      <MonthInput label="Month" value="2026-12" onChange={nothing} />
    </InputProvider>
  ),
  calendar: () => (
    <InputProvider text={inputWords}>
      <Stepper
        text="December 2026"
        previous="Back"
        next="On"
        onPrevious={nothing}
        onNext={nothing}
      />
    </InputProvider>
  ),
  overlay: () => (
    <>
      <Menu label="More" items={[{ label: "Edit" }]} />
      <Tooltip text="Why">{(trigger) => <button {...trigger}>?</button>}</Tooltip>
      <Tabs
        label="Parts"
        items={[{ id: "a", label: "A", content: () => "a" }]}
        value="a"
        onChange={nothing}
      />
    </>
  ),
};

it.each(Object.keys(parts))("the server sends %s without inline styles", (name) => {
  const sent = html(parts[name]!);
  expect(sent.length).toBeGreaterThan(200);
  expect(sent).not.toMatch(/\sstyle=/);
});

it("the server sends dates, times and choices as they are read", () => {
  const sent = html(parts.inputs!);
  for (const value of ["5 Dec 2026", "9:30 pm", "Rina"]) expect(sent).toContain(`value="${value}"`);
});

it("the server sends no popup, even an open one", () => {
  const box = { open: true, onOpenChange: nothing, title: "Notice" };
  const sent = html(() => (
    <>
      <Dialog {...box}>x</Dialog>
      <Sheet {...box}>x</Sheet>
      <Confirm {...box} text="Sure?" action="Lock" onConfirm={nothing} />
      <Popover {...box} label="Notice" anchor={nothing}>
        x
      </Popover>
      <Toaster />
    </>
  ));
  expect(sent.replace(/<!--.*?-->/g, "")).toBe("");
});

it("the server sends a form that says what it holds", () => {
  const sent = html(parts.form!);
  expect(sent).toMatch(/<option[^>]* selected/);
  expect(sent).toContain('autocomplete="off"');
  // Saving is not possible yet: a submit would load the page again.
  expect(sent).toMatch(/<button type="submit"[^>]* disabled/);
});

it("the server sends the names of the columns and places for eight rows", () => {
  const sent = html(() => (
    <DataProvider text={dataWords}>
      <DataTable {...list} rows={undefined} />
    </DataProvider>
  ));
  expect(sent).toMatch(/<caption[^>]*>Reciters/);
  expect(sent).toContain("Code");
  expect(sent.split("<tbody")[1]!.match(/<tr/g)).toHaveLength(8);
  expect(sent).toContain('aria-busy="true"');
});

// Last, when every part was rendered. A set signal does nothing there but warn.
it("no part sets a signal while the server renders it", () => {
  for (const part of Object.values(parts)) html(part);
  expect(said.filter((text) => text.includes("SERVER_WRITE"))).toEqual([]);
});
