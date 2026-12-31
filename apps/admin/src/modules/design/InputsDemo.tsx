// The inputs with a box of their own: dates, times, numbers and choices.
import { createTranslator } from "@qp/ui";
import { Field, Form, FormErrors, Select, SubmitButton } from "@qp/ui/form";
import {
  ChooseSeveral,
  Combobox,
  DateInput,
  DateRangeInput,
  FileInput,
  MonthInput,
  NumberInput,
  SelectSeveral,
  TimeInput,
  type Choice,
} from "@qp/ui/form/inputs";
import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";

import { Sample, idle, wait } from "./Sample";
import { LANGUAGES, PUBLISHERS, SURAHS, TRANSLATORS, words } from "./words.en";

const w = createTranslator(words);
const PERMISSION = { id: "1" };
const named = (names: readonly string[]): Choice[] =>
  names.map((name) => ({ value: name, label: name }));
const PEOPLE: Choice[] = TRANSLATORS.map(([label, detail], i) => ({
  value: String(i),
  label,
  detail,
}));

export function Inputs(): JSX.Element {
  const [sent, setSent] = createSignal("");
  const [month, setMonth] = createSignal("2026-12");
  /** The choices together with the text they answer, as one answer of the API holds them. */
  const [found, setFound] = createSignal<{ text?: string; choices: Choice[] }>({ choices: [] });

  let asked = "";
  const search = async (query: string): Promise<void> => {
    asked = query;
    await wait(500);
    if (asked !== query) return;
    const text = query.toLowerCase();
    setFound({
      text: query,
      choices: PEOPLE.filter((p) => `${p.label} ${p.detail ?? ""}`.toLowerCase().includes(text)),
    });
  };

  return (
    <Section title={w("inputs")}>
      <Form
        record={PERMISSION}
        save={idle}
        onSubmit={(fields) => {
          const values = { ...Object.fromEntries(fields), languages: fields.getAll("languages") };
          setSent(JSON.stringify(values));
          return true;
        }}
        class="grid gap-x-6 gap-y-4 [--answer:none] md:grid-cols-2"
      >
        <div class="empty:hidden md:col-span-2">
          <FormErrors />
        </div>
        <Sample of="dateField">
          <Field name="starts_on" label={w("startsOn")} hint={w("startsOnHint")} required>
            {(c) => <DateInput {...c} min="2026-12-01" max="2027-06-30" />}
          </Field>
        </Sample>
        <Sample of="birthField">
          <Field name="edition" label={w("born")}>
            {(c) => <DateInput {...c} birth />}
          </Field>
        </Sample>
        <Sample of="rangeField" class="md:col-span-2">
          <DateRangeInput
            from={{
              name: "from",
              label: w("firstDay"),
              required: true,
              defaultValue: "2026-12-28",
            }}
            to={{ name: "to", label: w("lastDay"), required: true, defaultValue: "2026-12-30" }}
          />
        </Sample>
        <Sample of="monthField">
          <MonthInput label={w("month")} value={month()} onChange={setMonth} max="2027-02" />
        </Sample>
        <Sample of="timeField">
          <Field name="send_at" label={w("sendAt")}>
            {(c) => <TimeInput {...c} defaultValue="09:00" />}
          </Field>
        </Sample>
        <Sample of="numberField">
          <Field name="speed" label={w("wordsPerMinute")}>
            {(c) => <NumberInput {...c} step="1" max="300" unit={w("perMinute")} />}
          </Field>
        </Sample>
        <Sample of="signedField">
          <Field name="louder" label={w("louder")}>
            {(c) => <NumberInput {...c} min="-5" max="5" step="0.5" unit={w("decibels")} />}
          </Field>
        </Sample>
        <Sample of="search">
          <Field name="translator" label={w("translator")} hint={w("translatorHint")}>
            {(c) => (
              <Combobox
                {...c}
                label={w("translator")}
                choices={found().choices}
                choicesFor={found().text}
                defaultChoice={PEOPLE[0]}
                onSearch={(query) => void search(query)}
              />
            )}
          </Field>
        </Sample>
        <Sample of="searchAdd">
          <Field name="publisher" label={w("publisher")}>
            {(c) => (
              <Combobox
                {...c}
                label={w("publisher")}
                choices={named(PUBLISHERS)}
                onAdd={(label) => wait(600).then(() => ({ value: label, label }))}
                addLabel={(label) => w("add", { text: label })}
              />
            )}
          </Field>
        </Sample>
        <Sample of="selectSearch">
          <Field name="surah" label={w("name")}>
            {(c) => <Select {...c} placeholder={w("chooseSurah")} options={named(SURAHS)} />}
          </Field>
        </Sample>
        <Sample of="selectSeveral">
          <Field name="languages" label={w("languages")} hint={w("languagesHint")}>
            {(c) => (
              <SelectSeveral
                {...c}
                label={w("languages")}
                placeholder={w("chooseLanguages")}
                options={named(LANGUAGES)}
                defaultValue={["Arabic", "English"]}
              />
            )}
          </Field>
        </Sample>
        <Sample of="chooseSeveral">
          <ChooseSeveral
            name="days"
            label={w("days")}
            options={[
              { value: "mon", label: w("monday") },
              { value: "thu", label: w("thursday") },
              { value: "fri", label: w("friday") },
            ]}
            defaultValue={["fri"]}
          />
        </Sample>
        <Sample of="fileField" class="md:col-span-2">
          <Field name="letter" label={w("letter")} hint={w("letterHint")}>
            {(c) => <FileInput {...c} accept=".pdf,.jpg,.jpeg,.png" maxBytes={20_000_000} />}
          </Field>
        </Sample>
        <Sample of="submit" class="md:col-span-2">
          <SubmitButton>{w("send")}</SubmitButton>
          <p role="status" class="mt-2 min-h-6 text-small [overflow-wrap:anywhere] text-ink-2">
            {sent() && w("sent", { values: sent() })}
          </p>
        </Sample>
      </Form>
    </Section>
  );
}
