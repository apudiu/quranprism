// A form with the parts every form is made of.
import { ApiError } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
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
  Switch,
  TextArea,
} from "@qp/ui/form";
import { Section } from "@qp/ui/foundation";
import { showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";

import { Sample, Tag, nothing, wait } from "./Sample";
import { words } from "./words.en";

const w = createTranslator(words);
const RECITER = { id: "1" };

export function Fields(): JSX.Element {
  const [isSaving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<unknown>(null);
  const save = async (fields: FormData): Promise<boolean> => {
    setSaving(true);
    setError(null);
    await wait(800);
    setSaving(false);
    if (fields.get("short_name") !== "taken") {
      showToast(w("saved"));
      return true;
    }
    setError(new ApiError(409, { code: "short_name_taken" }));
    return false;
  };
  return (
    <Section title={w("form")}>
      <p class="max-w-prose text-ink-2">{w("formIntro")}</p>
      <Form
        record={RECITER}
        save={{ isPending: isSaving(), isBlocked: false, error: error() }}
        codes={{ short_name_taken: { field: "short_name", text: w("taken") } }}
        onSubmit={save}
        class="mt-4 grid gap-x-6 gap-y-4 [--answer:none] md:grid-cols-2"
      >
        <div class="empty:hidden md:col-span-2">
          <FormErrors />
        </div>
        <Sample of="textField">
          <Field name="name" label={w("fullName")} required defaultValue={w("yusuf")} />
        </Sample>
        <Sample of="hintField">
          <Field name="short_name" label={w("shortName")} hint={w("shortNameHint")} required />
        </Sample>
        <Sample of="emailField">
          <Field name="email" label={w("email")} type="email" />
        </Sample>
        <Sample of="select">
          <Field name="kind" label={w("kind")} required>
            {(c) => (
              <Select
                {...c}
                placeholder={w("choose")}
                options={[
                  { value: "slow", label: w("slow") },
                  { value: "middle", label: w("middle") },
                  { value: "fast", label: w("fast") },
                ]}
              />
            )}
          </Field>
        </Sample>
        <Sample of="password">
          <Field name="password" label={w("password")} autocomplete="new-password">
            {(c) => <PasswordInput {...c} />}
          </Field>
        </Sample>
        <Sample of="textArea" class="md:col-span-2">
          <Field name="note" label={w("note")}>
            {(c) => <TextArea {...c} />}
          </Field>
        </Sample>
        <Sample of="radios">
          <RadioGroup
            name="start"
            label={w("start")}
            defaultValue="arabic"
            required
            options={[
              { value: "arabic", label: w("startArabic") },
              { value: "meaning", label: w("startMeaning"), hint: w("startHint") },
            ]}
          />
        </Sample>
        <Sample of="segmented">
          <Segmented
            name="repeat"
            label={w("repeat")}
            defaultValue="never"
            required
            options={[
              { value: "never", label: w("never") },
              { value: "ayah", label: w("one") },
              { value: "surah", label: w("whole") },
            ]}
          />
        </Sample>
        <Sample of="checkboxes">
          <CheckboxGroup
            name="speaks"
            label={w("tongues")}
            defaultValue={["en"]}
            options={[
              { value: "en", label: w("english") },
              { value: "fa", label: w("persian") },
            ]}
          />
        </Sample>
        <Sample of="checkbox">
          <Checkbox name="joined" label={w("joined")} hint={w("joinedHint")} defaultChecked />
        </Sample>
        <Sample of="requiredCheckbox">
          <Checkbox name="sure" label={w("sure")} required />
        </Sample>
        <Tag of="saveBar" class="md:col-span-2" />
        <SaveBar class="md:col-span-2" />
      </Form>
    </Section>
  );
}

/** One that saves by itself, and one that the API refuses each time. */
export function Switches(): JSX.Element {
  const [isOn, setOn] = createSignal(true);
  const [isSaving, setSaving] = createSignal(false);
  const [isTrying, setTrying] = createSignal(false);
  const [error, setError] = createSignal<unknown>(null);
  return (
    <Section title={w("switches")}>
      <div class="grid max-w-md gap-6">
        <Sample of="switch">
          <Switch
            label={w("notices")}
            hint={w("noticesHint")}
            checked={isOn()}
            busy={isSaving()}
            onChange={(on) => {
              setSaving(true);
              void wait(1200).then(() => {
                setSaving(false);
                setOn(on);
              });
            }}
          />
        </Sample>
        <Sample of="switchRefused">
          <Switch
            label={w("noticesFail")}
            hint={w("noticesFailHint")}
            checked={false}
            busy={isTrying()}
            onChange={() => {
              setTrying(true);
              setError(null);
              void wait(1200).then(() => {
                setTrying(false);
                setError(new ApiError(500, {}));
              });
            }}
            problem={
              <Show when={error()}>
                {(reason) => <ErrorNotice message={w("notSwitched")} error={reason()} />}
              </Show>
            }
          />
        </Sample>
        <Sample of="switchOff">
          <Switch label={w("joined")} checked={false} onChange={nothing} />
        </Sample>
        <Sample of="switchOn">
          <Switch label={w("joined")} checked onChange={nothing} />
        </Sample>
        <Sample of="switchBusy">
          <Switch label={w("joined")} checked busy onChange={nothing} />
        </Sample>
        <Sample of="switchOffDisabled">
          <Switch label={w("joined")} checked={false} disabled onChange={nothing} />
        </Sample>
        <Sample of="switchOnDisabled">
          <Switch label={w("joined")} checked disabled onChange={nothing} />
        </Sample>
      </div>
    </Section>
  );
}
