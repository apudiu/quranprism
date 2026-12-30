import type { JSX } from "@solidjs/web";
import { Show, untrack } from "solid-js";

import { CheckboxGroup, Field } from "../../form";
import { SEARCH_FROM, type Choice } from "../pick/choice";
import { SelectSeveral } from "./SelectSeveral";

/**
 * Any number of a list whose length the company decides: its departments, the options
 * of a field of its own. A few stand on the page with a tick each; from 8 on they are a
 * list with a search. The form gets the same of both: FormData.getAll(name).
 */
export function ChooseSeveral(props: {
  name: string;
  label: string;
  hint?: string;
  required?: boolean;
  options: Choice[];
  defaultValue?: readonly string[];
  /** While nothing is chosen from the list: "Choose departments". */
  placeholder?: string;
}): JSX.Element {
  // Once: with one more that somebody adds meanwhile, what was ticked would be gone.
  const isLong = untrack(() => props.options.length >= SEARCH_FROM);
  return (
    <Show
      when={isLong}
      fallback={
        <CheckboxGroup
          name={props.name}
          label={props.label}
          hint={props.hint}
          required={props.required}
          options={props.options.map(({ detail, ...option }) => ({ ...option, hint: detail }))}
          defaultValue={props.defaultValue}
        />
      }
    >
      <Field name={props.name} label={props.label} hint={props.hint} required={props.required}>
        {(control) => (
          <SelectSeveral
            {...control}
            label={props.label}
            options={props.options}
            defaultValue={props.defaultValue}
            placeholder={props.placeholder}
          />
        )}
      </Field>
    </Show>
  );
}
