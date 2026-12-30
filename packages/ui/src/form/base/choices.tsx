import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, omit } from "solid-js";

import { useText } from "../../provider";
import { tellNow, useForm } from "./context";
import { labelOf, withValue, type Offered } from "./offered";
import { Clash, Hint, Problem, TICK } from "./parts";

/** Two to four short words side by side, of which one is chosen: around them, each, and the radio button in it. */
const SEGMENTS = "segments grid min-h-12 auto-cols-fr grid-flow-col md:inline-grid md:min-h-10";
const SEGMENT =
  "segment px-4 text-center text-ink-2 hover:text-ink has-checked:font-semibold has-checked:text-ink has-disabled:text-ink-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ink";
const SEGMENT_INPUT = "absolute inset-0 appearance-none outline-none";

/** Says to the form that these controls are one field, and what is wrong with it. */
function useField(props: {
  readonly name: string;
  readonly label: string;
  readonly required?: boolean;
}) {
  const form = useForm();
  createEffect(
    () => ({ name: props.name, label: props.label, required: props.required ?? false }),
    (field) => form.register(field),
  );
  return {
    problem: () => form.problem(props.name),
    isClashing: () => form.isClashing(props.name),
    autocomplete: () => (form.autocomplete === "off" ? "off" : undefined),
  };
}

const ids = (...list: (string | false | undefined)[]): string | undefined =>
  list.filter(Boolean).join(" ") || undefined;

/**
 * Yes or no, as part of a form. For what saves at once, use Switch. With only two
 * answers it cannot clash: whoever changed it as well gave the same one.
 */
export function Checkbox(props: {
  name: string;
  label: string;
  hint?: string;
  /** What the form sends when it is ticked; "on" otherwise. */
  value?: string;
  defaultChecked?: boolean;
  /** It has to be ticked. */
  required?: boolean;
  disabled?: boolean;
  /** For what the page shows at once; the form reads the box when it is sent. */
  onChange?: (checked: boolean) => void;
  class?: string;
}): JSX.Element {
  const id = createUniqueId();
  const field = useField(props);
  return (
    <div data-field={props.name} class={props.class}>
      <label class="flex min-h-11 items-start gap-3 py-2.5 md:min-h-8 md:py-1">
        <input
          type="checkbox"
          name={props.name}
          value={props.value}
          defaultChecked={props.defaultChecked}
          required={props.required}
          disabled={props.disabled}
          autocomplete={field.autocomplete()}
          onChange={(e) => props.onChange?.(e.currentTarget.checked)}
          aria-invalid={field.problem() ? "true" : undefined}
          aria-describedby={ids(field.problem() && `${id}-problem`, props.hint && `${id}-hint`)}
          class={[TICK, "rounded-cell"]}
        />
        <span class={["min-w-0", { "is-required": props.required && !props.disabled }]}>
          {props.label}
        </span>
      </label>
      <Show when={field.problem()}>
        {(problem) => (
          <div class="pl-8">
            <Problem id={`${id}-problem`}>{problem()}</Problem>
          </div>
        )}
      </Show>
      <Show when={props.hint}>
        {(hint) => (
          <Hint id={`${id}-hint`} class={field.problem() ? "mt-1 pl-8" : "-mt-2 pl-8 md:-mt-1"}>
            {hint()}
          </Hint>
        )}
      </Show>
    </div>
  );
}

export interface Choice {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface ChoiceProps {
  name: string;
  label: string;
  hint?: string;
  options: Choice[];
  defaultValue?: string | null;
  required?: boolean;
  disabled?: boolean;
  /** What the record calls its value, for when the options do not have it (any more). */
  defaultLabel?: string;
  /** For what the page shows at once; the form reads the choice when it is sent. */
  onChange?: (value: string) => void;
  class?: string;
}

/** The options, and what the record holds although it is not among them. */
function useOptions(props: ChoiceProps): () => (Choice | Offered)[] {
  const text = useText();
  tellNow(props, { words: () => labelOf(props) });
  return createMemo(() =>
    withValue(props.options, [
      props.defaultValue
        ? { value: props.defaultValue, label: props.defaultLabel ?? text.noLongerOffered }
        : undefined,
    ]),
  );
}

function Group(
  props: ChoiceProps & {
    children: JSX.Element;
    problem?: string;
    isClashing: boolean;
    id: string;
    /** Boxes to tick, which are no radio buttons and cannot be said to be required together. */
    isMany?: boolean;
  },
) {
  return (
    <fieldset
      role={props.isMany ? "group" : "radiogroup"}
      data-field={props.name}
      disabled={props.disabled}
      aria-required={props.required && !props.isMany ? "true" : undefined}
      aria-invalid={props.problem && !props.isMany ? "true" : undefined}
      aria-describedby={ids(
        props.problem && `${props.id}-problem`,
        props.isClashing && `${props.id}-clash`,
        props.hint && `${props.id}-hint`,
      )}
      class={["min-w-0", props.class]}
    >
      <legend
        class={[
          "text-small font-medium text-ink-2",
          // Tick boxes have no attribute that says it, so the star itself is read out.
          { "is-required": props.required && !props.disabled, "is-read-out": props.isMany },
        ]}
      >
        {props.label}
      </legend>
      {props.children}
      <Show when={props.problem}>
        {(problem) => <Problem id={`${props.id}-problem`}>{problem()}</Problem>}
      </Show>
      <Clash id={`${props.id}-clash`} name={props.name} label={props.label} />
      <Show when={props.hint}>{(hint) => <Hint id={`${props.id}-hint`}>{hint()}</Hint>}</Show>
    </fieldset>
  );
}

/** One of a few, each on its own line. */
export function RadioGroup(props: ChoiceProps): JSX.Element {
  const id = createUniqueId();
  const field = useField(props);
  const options = useOptions(props);
  return (
    <Group {...props} id={id} problem={field.problem()} isClashing={field.isClashing()}>
      <div class="mt-1">
        <For each={options()} keyed={(option) => option.value}>
          {(option) => (
            <label class="flex min-h-11 items-start gap-3 py-2.5 md:min-h-8 md:py-1">
              <input
                type="radio"
                name={props.name}
                value={option().value}
                defaultChecked={option().value === props.defaultValue}
                disabled={option().disabled}
                required={props.required}
                autocomplete={field.autocomplete()}
                class={[TICK, "rounded-full"]}
                onChange={() => props.onChange?.(option().value)}
              />
              <span class="min-w-0">
                {option().label}
                <Show when={(option() as Choice).hint}>
                  {(hint) => <span class="block text-small text-ink-3">{hint()}</span>}
                </Show>
              </span>
            </label>
          )}
        </For>
      </div>
    </Group>
  );
}

/** So many stand on the page as they are; more get a box of their own to scroll in. */
const MANY = 12;

/**
 * Any number of a few. All boxes have the one name, so FormData.getAll(name) has what
 * was ticked, and what the API says about the field stands under all of them. Somebody
 * else's tick on another box stays: each box is kept by itself. One that is disabled
 * stays as it is in the record, and is sent so.
 */
export function CheckboxGroup(
  props: Omit<ChoiceProps, "defaultValue" | "defaultLabel" | "onChange"> & {
    defaultValue?: readonly string[];
  },
): JSX.Element {
  const id = createUniqueId();
  const field = useField(props);
  return (
    <Group
      {...omit(props, "defaultValue")}
      isMany
      id={id}
      problem={field.problem()}
      isClashing={field.isClashing()}
    >
      <div
        class={[
          "mt-1",
          {
            "max-h-80 overflow-y-auto rounded-control border border-edge px-3 py-1":
              props.options.length > MANY,
          },
        ]}
      >
        <For each={props.options} keyed={(option) => option.value}>
          {(option) => (
            <label class="flex min-h-11 items-start gap-3 py-2.5 md:min-h-8 md:py-1">
              <input
                type="checkbox"
                name={props.name}
                value={option().value}
                defaultChecked={props.defaultValue?.includes(option().value) ?? false}
                disabled={option().disabled}
                autocomplete={field.autocomplete()}
                aria-invalid={field.problem() ? "true" : undefined}
                class={[TICK, "rounded-cell"]}
              />
              <span class="min-w-0 [overflow-wrap:anywhere]">
                {option().label}
                <Show when={option().hint}>
                  {(hint) => <span class="block text-small text-ink-3">{hint()}</span>}
                </Show>
              </span>
            </label>
          )}
        </For>
      </div>
    </Group>
  );
}

/** One of two to four short words, side by side. The same radio buttons underneath. */
export function Segmented(props: ChoiceProps): JSX.Element {
  const id = createUniqueId();
  const field = useField(props);
  const options = useOptions(props);
  return (
    <Group {...props} id={id} problem={field.problem()} isClashing={field.isClashing()}>
      <div class={["mt-1", SEGMENTS]}>
        <For each={options()} keyed={(option) => option.value}>
          {(option) => (
            <label class={SEGMENT} data-label={option().label}>
              <input
                type="radio"
                name={props.name}
                value={option().value}
                defaultChecked={option().value === props.defaultValue}
                disabled={option().disabled}
                required={props.required}
                autocomplete={field.autocomplete()}
                class={SEGMENT_INPUT}
                onChange={() => props.onChange?.(option().value)}
              />
              {option().label}
            </label>
          )}
        </For>
      </div>
    </Group>
  );
}

/**
 * On or off, and saved at once: it belongs to no form. It turns when it is pressed, with a ring
 * in its knob until the API agreed. Refused, it goes back to what is saved, and `problem` says why.
 */
export function Switch(props: {
  label: string;
  hint?: string;
  /** undefined while it is loading. */
  checked: boolean | undefined;
  onChange: (checked: boolean) => void;
  /** Being saved, and until `checked` is the new one. */
  busy?: boolean;
  /** Why the last press was not saved. Usually an ErrorNotice. */
  problem?: JSX.Element;
  disabled?: boolean;
}): JSX.Element {
  const id = createUniqueId();
  const text = useText();
  const [wanted, setWanted] = createSignal<boolean>();
  const isOn = (): boolean => (props.busy ? wanted() : undefined) ?? props.checked ?? false;
  createEffect(
    () => props.busy,
    (isBusy, wasBusy) => {
      if (wasBusy && !isBusy) setWanted(undefined);
    },
  );
  return (
    <div>
      <label class="flex min-h-11 items-center justify-between gap-4">
        <span class="min-w-0">{props.label}</span>
        <input
          type="checkbox"
          role="switch"
          autocomplete="off"
          checked={isOn()}
          disabled={props.disabled || props.checked === undefined}
          aria-busy={props.busy ? "true" : undefined}
          aria-describedby={ids(props.hint && `${id}-hint`)}
          class="switch"
          onChange={(e) => {
            const next = e.currentTarget.checked;
            if (!props.busy) {
              setWanted(next);
              props.onChange(next);
            }
            // What is shown is decided by isOn alone.
            e.currentTarget.checked = isOn();
          }}
        />
        <Show when={props.busy}>
          <span class="sr-only">{text.working}</span>
        </Show>
      </label>
      <Show when={props.hint}>
        {(hint) => (
          <Hint id={`${id}-hint`} class="-mt-2 pr-16">
            {hint()}
          </Hint>
        )}
      </Show>
      {props.problem}
    </div>
  );
}
