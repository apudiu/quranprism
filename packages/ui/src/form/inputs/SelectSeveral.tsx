import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, untrack } from "solid-js";

import { ChevronDown } from "../../icons";
import { onDemand } from "../../overlay/on-demand";
import { tellNow, useForm } from "../base/context";
import { BOX } from "../base/parts";
import type { FieldControl } from "../../form";
import type { Choice } from "../pick/choice";
import { useInputs } from "./settings";

export type SeveralProps = FieldControl & {
  /** The name of the field, for the list. */
  label: string;
  options: Choice[];
  defaultValue?: readonly string[];
  /** While nothing is chosen: "Choose departments". */
  placeholder?: string;
  disabled?: boolean;
  onPick?: (values: string[]) => void;
};

/**
 * Any number of a list, inside a Field: with a search and a tick for each. The list
 * stays open. One that is chosen stands in the field by its name, more as "3 selected".
 * For up to 7 a CheckboxGroup shows them all at once, which is better; where the number
 * is not known, ChooseSeveral decides. One that is disabled stays as the record has it.
 *
 * FormData.getAll(name) has what was chosen.
 *
 *   <Field name="departments" label={…}>
 *     {(c) => <SelectSeveral {...c} label={…} options={…} defaultValue={…} />}
 *   </Field>
 */
export function SelectSeveral(props: SeveralProps): JSX.Element {
  const form = useForm();
  const inputs = useInputs();
  const [live] = onDemand(() => import("../pick/live/SeveralBox"));
  let select: HTMLSelectElement | undefined;

  const named = (values: readonly string[]): Choice[] =>
    props.options.filter((o) => values.includes(o.value));
  tellNow(props, {
    words: () =>
      named(props.defaultValue ?? [])
        .map((o) => o.label)
        .join(", "),
  });
  const chosen = createMemo((): Choice[] => {
    form.version();
    return named(
      select
        ? [...select.selectedOptions].map((option) => option.value)
        : (props.defaultValue ?? []),
    );
  });

  return (
    <div class="relative">
      {/* What the form reads. */}
      <select
        ref={(el) => {
          select = el;
        }}
        multiple
        name={props.name}
        required={props.required}
        disabled={props.disabled}
        autocomplete={props.autocomplete}
        tabindex={-1}
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
      >
        <For each={props.options} keyed={(option) => option.value}>
          {(option) => (
            <option
              value={option().value}
              defaultSelected={props.defaultValue?.includes(option().value) ?? false}
            >
              {option().label}
            </option>
          )}
        </For>
      </select>
      <Show
        when={live()}
        keyed
        fallback={
          <div class={BOX}>
            <span
              class={["min-w-0 grow truncate px-3 py-2", { "text-ink-3": chosen().length === 0 }]}
            >
              {chosen().length > 1
                ? inputs.text.selected(chosen().length)
                : (chosen()[0]?.label ?? props.placeholder)}
            </span>
            <span aria-hidden="true" class="flex shrink-0 items-center pr-3 text-ink-2">
              <ChevronDown class="size-4.5" />
            </span>
          </div>
        }
      >
        {({ SeveralBox }) => (
          <SeveralBox several={props} chosen={chosen()} field={untrack(() => select)!} />
        )}
      </Show>
    </div>
  );
}
